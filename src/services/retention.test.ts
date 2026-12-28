import { beforeEach, describe, expect, it } from "vitest";
import { Actor } from "../auth/types";
import { Booking } from "../domain/types";
import { EventBus } from "../events/bus";
import { DomainEvent } from "../events/types";
import { InMemoryStore } from "../store/store";
import { RetentionService } from "./retention";

const NOW = new Date("2026-12-28T12:00:00.000Z");
const admin: Actor = { keyId: "k-admin", name: "root", role: "admin" };
const viewer: Actor = { keyId: "k-viewer", name: "screen", role: "viewer" };

let store: InMemoryStore;
let events: DomainEvent[];
let retention: RetentionService;

function addBooking(id: string, end: string): Booking {
  const start = new Date(new Date(end).getTime() - 60 * 60 * 1000).toISOString();
  return store.addBooking({
    id,
    resourceId: "r1",
    bookedBy: "Ada",
    start,
    end,
    status: "confirmed",
    createdBy: "k-member",
    createdAt: start,
  } as Booking);
}

beforeEach(() => {
  store = new InMemoryStore();
  events = [];
  const bus = new EventBus();
  bus.subscribe("*", (envelope) => events.push(envelope.event));
  retention = new RetentionService(store, bus, undefined, () => NOW);
  addBooking("old", "2026-08-01T10:00:00.000Z");
  addBooking("recent", "2026-12-20T10:00:00.000Z");
  addBooking("upcoming", "2027-01-10T10:00:00.000Z");
});

const ids = () => store.listBookings().map((b) => b.id);

describe("RetentionService", () => {
  it("purges only bookings that ended before the cutoff", () => {
    const result = retention.purge({ olderThanDays: 90 }, admin);

    expect(result).toMatchObject({ dryRun: false, bookings: 1 });
    expect(ids()).toEqual(["recent", "upcoming"]);
  });

  it("changes nothing on a dry run", () => {
    const result = retention.purge({ olderThanDays: 90, dryRun: true }, admin);

    expect(result).toMatchObject({ dryRun: true, bookings: 1 });
    expect(ids()).toEqual(["old", "recent", "upcoming"]);
    expect(events).toEqual([]);
  });

  it("removes the notes on purged bookings", () => {
    const note = { authorKeyId: "k-member", text: "hi", createdAt: NOW.toISOString() };
    store.addNote({ ...note, id: "n1", bookingId: "old" } as never);
    store.addNote({ ...note, id: "n2", bookingId: "recent" } as never);

    expect(retention.purge({ olderThanDays: 90 }, admin).notes).toBe(1);
    expect(store.listNotes().map((n) => n.id)).toEqual(["n2"]);
  });

  it("publishes one event with the totals", () => {
    retention.purge({ olderThanDays: 90 }, admin);

    expect(events).toEqual([
      {
        type: "retention.completed",
        cutoff: "2026-09-29T12:00:00.000Z",
        bookings: 1,
        notes: 0,
        attachments: 0,
      },
    ]);
  });

  it("rejects read-only keys", () => {
    expect(() => retention.purge({ olderThanDays: 90 }, viewer)).toThrow();
    expect(ids()).toHaveLength(3);
  });
});
