import { RequestHandler } from "express";
import multer from "multer";
import { AttachmentError } from "./types";

/** Name of the form field that carries the file. */
export const FILE_FIELD = "file";

/**
 * Parse a `multipart/form-data` upload with a single file in the `file`
 * field, so a browser form or `curl -F` can attach a file without setting the
 * filename and content type by hand. The file is held in memory and handed to
 * the attachment service, which does its own validation and writes it to disk.
 */
export function singleFileUpload(maxBytes: number): RequestHandler {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxBytes, files: 1 },
  }).single(FILE_FIELD);

  return (req, res, next) => {
    upload(req, res, (err: unknown) => {
      if (!err) {
        next();
        return;
      }
      if (err instanceof multer.MulterError) {
        const tooLarge = err.code === "LIMIT_FILE_SIZE";
        next(
          new AttachmentError(
            tooLarge ? `Attachment exceeds the ${maxBytes} byte limit` : `Invalid upload: ${err.message}`,
            tooLarge ? 413 : 400,
          ),
        );
        return;
      }
      next(err);
    });
  };
}
