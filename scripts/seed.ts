/**
 * Load a running Booking API with generated resources and bookings.
 *
 *   npm run seed -- --key bk_... --rooms 5 --days 14 --per-day 3
 *
 * Unlike BOOKING_DEMO_DATA, which seeds a fixed set at start-up, this talks to
 * the HTTP API, so it also exercises auth, validation and conflict handling.
 * Development only: it is not part of the build and is never deployed.
 */
import minimist from "minimist";

const NAMES = ["Ada", "Grace", "Alan", "Katherine", "Edsger", "Barbara", "Donald", "Margaret"];
const ROOMS = ["Atlas", "Birch", "Cedar", "Dogwood", "Elm", "Fir", "Ginkgo", "Hazel"];

const args = minimist(process.argv.slice(2), {
  string: ["url", "key"],
  boolean: ["help", "dry-run"],
  alias: { h: "help", u: "url", k: "key" },
  default: { url: "http://localhost:3000", rooms: 3, days: 7, "per-day": 2 },
});

if (args.help) {
  console.log(
    [
      "Usage: npm run seed -- [options]",
      "",
      "  -u, --url <url>     API base URL (default http://localhost:3000)",
      "  -k, --key <key>     Admin API key (default $BOOKING_ADMIN_KEY)",
      "      --rooms <n>     Resources to create (default 3)",
      "      --days <n>      Days of bookings, starting today (default 7)",
      "      --per-day <n>   Bookings per resource per day (default 2)",
      "      --dry-run       Print what would be sent without calling the API",
    ].join("\n"),
  );
  process.exit(0);
}

const key: string | undefined = args.key ?? process.env.BOOKING_ADMIN_KEY;
if (!key && !args["dry-run"]) {
  console.error("An admin key is required: pass --key or set BOOKING_ADMIN_KEY.");
  process.exit(1);
}

function count(name: string, max: number): number {
  const n = Number(args[name]);
  if (!Number.isInteger(n) || n < 1 || n > max) {
    console.error(`--${name} must be a whole number between 1 and ${max}.`);
    process.exit(1);
  }
  return n;
}

async function post<T>(path: string, body: unknown): Promise<T | null> {
  if (args["dry-run"]) {
    console.log(`POST ${path} ${JSON.stringify(body)}`);
    return null;
  }
  const res = await fetch(new URL(path, args.url), {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`POST ${path} failed with ${res.status}: ${await res.text()}`);
  }
  return (await res.json()) as T;
}

async function main(): Promise<void> {
  const rooms = count("rooms", ROOMS.length);
  const days = count("days", 60);
  const perDay = count("per-day", 8);

  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);

  let bookings = 0;
  for (let r = 0; r < rooms; r++) {
    const resource = await post<{ id: string }>("/resources", { name: ROOMS[r], capacity: 1 });
    const resourceId = resource?.id ?? `<${ROOMS[r]}>`;
    for (let d = 0; d < days; d++) {
      for (let slot = 0; slot < perDay; slot++) {
        const start = new Date(today.getTime() + d * 86_400_000 + (9 + slot) * 3_600_000);
        const end = new Date(start.getTime() + 3_600_000);
        await post("/bookings", {
          resourceId,
          bookedBy: NAMES[(r + d + slot) % NAMES.length],
          start: start.toISOString(),
          end: end.toISOString(),
        });
        bookings++;
      }
    }
  }
  console.log(`${args["dry-run"] ? "Would create" : "Created"} ${rooms} resources and ${bookings} bookings.`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
