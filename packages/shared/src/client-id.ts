/**
 * Field error `id` when the time in a UUID v7 from the device is more than 24 hours away from the
 * time of the server (ADR 0017): the clock of the device is wrong, or the request is too old.
 */
export const CLIENT_ID_OUT_OF_WINDOW = 'CLIENT_ID_OUT_OF_WINDOW';
