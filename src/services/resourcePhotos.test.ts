import { afterAll, beforeAll, describe, expect, it } from "vitest";
import http from "http";
import { AddressInfo } from "net";
import { createDownloader, ResourcePhotoService, ResourcePhotoError, FetchLike } from "./resourcePhotos";
import { NotFoundError } from "./bookingService";
import { InMemoryStore } from "../store/store";

function storeWithResource(id = "r1") {
  const store = new InMemoryStore();
  store.addResource({ id, name: "Room A", capacity: 1, createdBy: "k1" });
  return store;
}

function okFetch(body = "img", contentType = "image/png"): FetchLike {
  return async () => ({
    ok: true,
    status: 200,
    headers: { get: (n: string) => (n.toLowerCase() === "content-type" ? contentType : null) },
    arrayBuffer: async () => new TextEncoder().encode(body).buffer,
  });
}

describe("ResourcePhotoService", () => {
  it("downloads and stores a photo for a resource", async () => {
    const svc = new ResourcePhotoService(storeWithResource(), okFetch("PNGDATA"));
    const photo = await svc.setFromUrl("r1", "https://cdn.example.com/a.png");
    expect(photo.contentType).toBe("image/png");
    expect(photo.bytes.toString()).toBe("PNGDATA");
    expect(svc.get("r1").bytes.toString()).toBe("PNGDATA");
  });

  it("rejects an unknown resource", async () => {
    const svc = new ResourcePhotoService(new InMemoryStore(), okFetch());
    await expect(svc.setFromUrl("missing", "https://x/y.png")).rejects.toThrow(ResourcePhotoError);
  });

  it("throws when no photo has been set", () => {
    const svc = new ResourcePhotoService(storeWithResource(), okFetch());
    expect(() => svc.get("r1")).toThrow(NotFoundError);
  });

  it("surfaces a failed download", async () => {
    const svc = new ResourcePhotoService(storeWithResource(), async () => ({
      ok: false, status: 502, headers: { get: () => null }, arrayBuffer: async () => new ArrayBuffer(0),
    }));
    await expect(svc.setFromUrl("r1", "https://x/y.png")).rejects.toThrow(ResourcePhotoError);
  });
});

describe("createDownloader", () => {
  let server: http.Server;
  let base: string;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      if (req.url === "/photo.png") {
        res.writeHead(200, { "content-type": "image/png" });
        res.end("PNGDATA");
      } else if (req.url === "/moved") {
        res.writeHead(302, { location: "/photo.png" });
        res.end();
      } else if (req.url === "/big") {
        res.writeHead(200, { "content-type": "image/png" });
        res.end(Buffer.alloc(4096));
      } else if (req.url === "/slow") {
        // Never answers; the downloader has to give up on its own.
      } else {
        res.writeHead(404);
        res.end();
      }
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });

  it("downloads the bytes and content type", async () => {
    const res = await createDownloader()(`${base}/photo.png`);
    expect(res.ok).toBe(true);
    expect(res.headers.get("Content-Type")).toBe("image/png");
    expect(Buffer.from(await res.arrayBuffer()).toString()).toBe("PNGDATA");
  });

  it("follows redirects", async () => {
    const res = await createDownloader()(`${base}/moved`);
    expect(Buffer.from(await res.arrayBuffer()).toString()).toBe("PNGDATA");
  });

  it("reports an error status without throwing", async () => {
    const res = await createDownloader()(`${base}/missing`);
    expect(res.ok).toBe(false);
    expect(res.status).toBe(404);
  });

  it("refuses a photo over the size limit", async () => {
    await expect(createDownloader({ maxBytes: 1024 })(`${base}/big`)).rejects.toThrow(ResourcePhotoError);
  });

  it("gives up on a source that does not answer", async () => {
    await expect(createDownloader({ timeoutMs: 50 })(`${base}/slow`)).rejects.toThrow(/timeout/);
  });

  it("stores a downloaded photo through the service", async () => {
    const svc = new ResourcePhotoService(storeWithResource(), createDownloader());
    const photo = await svc.setFromUrl("r1", `${base}/photo.png`);
    expect(photo.bytes.toString()).toBe("PNGDATA");
  });
});
