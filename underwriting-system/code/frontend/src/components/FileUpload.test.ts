import { describe, it, expect, vi } from "vitest";

import { fileMatchesAccept, withFileTypeGuard, DEFAULT_ACCEPT } from "@/components/FileUpload";

const file = (name: string, type = "") => new File(["x"], name, { type });

describe("fileMatchesAccept", () => {
  it("accepts a PDF by MIME, by extension, and by extension when the MIME is missing", () => {
    expect(fileMatchesAccept(file("a.pdf", "application/pdf"), DEFAULT_ACCEPT)).toBe(true);
    expect(fileMatchesAccept(file("scan", "application/pdf"), DEFAULT_ACCEPT)).toBe(true); // MIME only
    expect(fileMatchesAccept(file("A.PDF", ""), DEFAULT_ACCEPT)).toBe(true); // extension, no MIME, case-insensitive
  });

  it("rejects a non-PDF", () => {
    expect(fileMatchesAccept(file("photo.png", "image/png"), DEFAULT_ACCEPT)).toBe(false);
    expect(fileMatchesAccept(file("notes.txt", "text/plain"), DEFAULT_ACCEPT)).toBe(false);
  });

  it("supports wildcard MIME tokens", () => {
    expect(fileMatchesAccept(file("p.png", "image/png"), ["image/*"])).toBe(true);
    expect(fileMatchesAccept(file("p.pdf", "application/pdf"), ["image/*"])).toBe(false);
  });
});

describe("withFileTypeGuard", () => {
  it("forwards a clean batch to onUpload and never warns", () => {
    const onUpload = vi.fn();
    const onReject = vi.fn();
    const guarded = withFileTypeGuard(onUpload, DEFAULT_ACCEPT, onReject);
    const files = [file("a.pdf", "application/pdf"), file("b.pdf", "application/pdf")];
    guarded(files);
    expect(onUpload).toHaveBeenCalledWith(files);
    expect(onReject).not.toHaveBeenCalled();
  });

  it("rejects the WHOLE batch and skips the upload when any file is the wrong type", () => {
    const onUpload = vi.fn();
    const onReject = vi.fn();
    const guarded = withFileTypeGuard(onUpload, DEFAULT_ACCEPT, onReject);
    const bad = file("photo.png", "image/png");
    guarded([file("a.pdf", "application/pdf"), bad]);
    expect(onUpload).not.toHaveBeenCalled(); // exit: nothing uploaded
    expect(onReject).toHaveBeenCalledWith([bad]); // warned with the offending file(s)
  });
});
