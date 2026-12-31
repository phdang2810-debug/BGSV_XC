// An error whose message can be shown to the user. field: the form field it is about, if any.
export class HttpError extends Error {
  constructor(status, message, field) {
    super(message);
    this.status = status;
    this.field = field;
  }
}
