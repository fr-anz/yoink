/** A backup that cannot be read; the message is shown to the user as-is. */
export class BackupError extends Error {
  override name = "BackupError";
}
