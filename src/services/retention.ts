import { assertPermission } from "../auth/apiKeys";
import { Actor } from "../auth/types";
import { AttachmentService } from "../attachments/attachments";
import { Booking } from "../domain/types";
import { EventBus } from "../events/bus";
import { NoteStore } from "../notes/notes";
import { BookingStore } from "../store/store";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface PurgeOptions {
  /** Purge bookings that ended more than this many days ago. */
  olderThanDays?: number;
  /** Report what would be purged without deleting anything. */
  dryRun?: boolean;
}

export interface PurgeResult {
  dryRun: boolean;
  /** Bookings that ended before this instant are purged (ISO-8601). */
  cutoff: string;
  bookings: number;
  notes: number;
  attachments: number;
}

/**
 * Permanently deletes old bookings together with their notes and attachments,
 * so the store does not grow forever and personal data is not kept longer
 * than it is needed.
 */
export class RetentionService {
  constructor(
    private readonly store: BookingStore & NoteStore,
    private readonly bus: EventBus,
    private readonly attachments?: AttachmentService,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  purge(options: PurgeOptions, actor: Actor): PurgeResult {
    assertPermission(actor, "bookings:write");

    const olderThanDays = options.olderThanDays ?? 0;
    const cutoff = new Date(this.clock().getTime() - olderThanDays * DAY_MS);
    const expired = this.store
      .listBookings()
      .filter((b) => new Date(b.end).getTime() < cutoff.getTime());

    const result: PurgeResult = {
      dryRun: options.dryRun === true,
      cutoff: cutoff.toISOString(),
      bookings: expired.length,
      notes: 0,
      attachments: 0,
    };
    for (const booking of expired) {
      this.purgeBooking(booking, result, actor);
    }

    if (!result.dryRun) {
      this.bus.publish(
        {
          type: "retention.completed",
          cutoff: result.cutoff,
          bookings: result.bookings,
          notes: result.notes,
          attachments: result.attachments,
        },
        actor,
      );
    }
    return result;
  }

  /** Add one booking's notes and files to `result`, deleting them unless it is a dry run. */
  private purgeBooking(booking: Booking, result: PurgeResult, actor: Actor): void {
    const notes = this.store.notesForBooking(booking.id);
    const files = this.attachments?.list(booking.id, actor) ?? [];
    result.notes += notes.length;
    result.attachments += files.length;
    if (result.dryRun) {
      return;
    }
    notes.forEach((note) => this.store.removeNote(note.id));
    files.forEach((file) => this.attachments?.remove(file.id, actor));
    this.store.removeBooking(booking.id);
  }
}
