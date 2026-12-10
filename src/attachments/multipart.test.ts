import { afterAll, beforeAll, describe, expect, it } from "vitest";
import express, { NextFunction, Request, Response } from "express";
import http from "http";
import { AddressInfo } from "net";
import { singleFileUpload } from "./multipart";
import { AttachmentError } from "./types";

let server: http.Server;
let base: string;

beforeAll(async () => {
  const app = express();
  app.post("/upload", singleFileUpload(1024), (req, res) => {
    res.json({
      filename: req.file?.originalname ?? null,
      contentType: req.file?.mimetype ?? null,
      bytes: req.file?.buffer.length ?? 0,
      note: req.body?.note ?? null,
    });
  });
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status = err instanceof AttachmentError ? err.status : 500;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  });
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.close();
});

function form(bytes: number, field = "file"): FormData {
  const body = new FormData();
  body.append(field, new Blob([new Uint8Array(bytes)], { type: "application/pdf" }), "agenda.pdf");
  body.append("note", "for the 9am");
  return body;
}

describe("singleFileUpload", () => {
  it("parses the file and the other form fields", async () => {
    const res = await fetch(`${base}/upload`, { method: "POST", body: form(100) });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      filename: "agenda.pdf",
      contentType: "application/pdf",
      bytes: 100,
      note: "for the 9am",
    });
  });

  it("rejects a file over the limit with 413", async () => {
    const res = await fetch(`${base}/upload`, { method: "POST", body: form(2048) });
    expect(res.status).toBe(413);
  });

  it("rejects a file sent under another field name", async () => {
    const res = await fetch(`${base}/upload`, { method: "POST", body: form(100, "document") });
    expect(res.status).toBe(400);
  });

  it("leaves requests that are not multipart alone", async () => {
    const res = await fetch(`${base}/upload`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    expect(res.status).toBe(200);
    expect((await res.json()).filename).toBeNull();
  });
});
