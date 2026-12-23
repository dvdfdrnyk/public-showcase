// Shared upload and text constants — safe to import in both client and server
// code. The values live in lib/limits.ts (one source for every input limit);
// these names stay for the code that already imports them.
import { BYTES, COUNT, TEXT } from '@/lib/limits';

export const MAX_IMAGE_SIZE_BYTES = BYTES.image; // 5MB
export const MAX_IMAGES_PER_REPLY = COUNT.imagesPerReply;

/** Longest reply body the API stores (characters). A thread is one Mongo
 * document (16 MB limit), so every embedded field is bounded. */
export const MAX_REPLY_BODY_CHARS = TEXT.replyBody;
/** Longest project body or thread body a route accepts (characters). */
export const MAX_LONG_TEXT_CHARS = TEXT.projectBody;
/** Longest tag label the API stores (characters); the tag picker stops there too. */
export const MAX_TAG_LABEL_CHARS = TEXT.tagLabel;
/** Longest thread synopsis the API stores (characters). */
export const MAX_SYNOPSIS_CHARS = TEXT.synopsis;
/** How many earlier synopses a thread keeps in synopsis_history. */
export const MAX_SYNOPSIS_HISTORY = COUNT.synopsisHistory;
