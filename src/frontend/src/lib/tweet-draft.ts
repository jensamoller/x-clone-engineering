// The rules for a tweet being written, before anything is sent. The limits are the API's own
// (POST /api/tweets and POST /api/upload): checking them here gives a clear message at once,
// and the API still has the last word.

export const TWEET_MAX_LENGTH = 280
export const IMAGE_MAX_BYTES = 5 * 1024 * 1024
export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"]

export const IMAGE_TYPE_MESSAGE =
  "That file can't be attached. Choose a JPEG, PNG, GIF or WebP image."
export const IMAGE_SIZE_MESSAGE = "That image is too large. The limit is 5 MB."
export const IMAGE_REJECTED_MESSAGE =
  "The image was not accepted. Choose a JPEG, PNG, GIF or WebP image of up to 5 MB."

/** The length the API counts: the text without the white space around it. */
export function tweetLength(text: string): number {
  return text.trim().length
}

/** The message for a text that is too long, or null when its length is fine. */
export function tweetTextProblem(text: string, kind: "tweet" | "reply" = "tweet"): string | null {
  const length = tweetLength(text)
  if (length <= TWEET_MAX_LENGTH) return null
  return `Your ${kind} is too long: ${length.toString()} of ${TWEET_MAX_LENGTH.toString()} characters.`
}

/** The message for a file that can't be attached, or null when it can. */
export function imageProblem(file: { type: string; size: number }): string | null {
  if (!IMAGE_TYPES.includes(file.type)) return IMAGE_TYPE_MESSAGE
  if (file.size > IMAGE_MAX_BYTES) return IMAGE_SIZE_MESSAGE
  return null
}

/** A tweet needs words or an image, and words that fit. */
export function canPostTweet(text: string, hasImage: boolean): boolean {
  const length = tweetLength(text)
  if (length > TWEET_MAX_LENGTH) return false
  return length > 0 || hasImage
}
