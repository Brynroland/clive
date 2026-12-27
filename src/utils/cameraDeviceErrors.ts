export function describeCameraDeviceError(error: unknown): string {
  const errorName =
    error && typeof error === 'object' && 'name' in error && typeof error.name === 'string'
      ? error.name
      : '';
  const nativeMessage =
    error instanceof Error && error.message
      ? error.message
      : '';

  switch (errorName) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return `[ACCESS_DENIED / ${errorName}] Camera access was denied. Check Windows camera privacy settings and retry.${nativeMessage ? ` Details: ${nativeMessage}` : ''}`;
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return `[DEVICE_NOT_FOUND / ${errorName}] The selected camera is disconnected or unavailable. Refresh devices and retry.${nativeMessage ? ` Details: ${nativeMessage}` : ''}`;
    case 'NotReadableError':
    case 'TrackStartError':
      return `[CAMERA_BUSY / ${errorName}] The camera was found but its video stream could not start. It may be in use by another app, or its driver may have failed.${nativeMessage ? ` Details: ${nativeMessage}` : ''}`;
    case 'OverconstrainedError':
    case 'ConstraintNotSatisfiedError':
      return `[UNSUPPORTED_FORMAT / ${errorName}] The camera rejected the requested video mode. Choose a lower resolution or frame rate.${nativeMessage ? ` Details: ${nativeMessage}` : ''}`;
    case 'SecurityError':
      return `[ACCESS_DENIED / ${errorName}] Camera access requires the desktop app or a secure browser context.${nativeMessage ? ` Details: ${nativeMessage}` : ''}`;
    case 'CameraOpenTimeoutError':
      return `[INITIALIZATION_FAILED / ${errorName}] The camera did not respond within 15 seconds. Retry, or reconnect the device.${nativeMessage ? ` Details: ${nativeMessage}` : ''}`;
    case 'AbortError':
      return `[INITIALIZATION_FAILED / ${errorName}] Camera initialization was interrupted. Retry the connection.${nativeMessage ? ` Details: ${nativeMessage}` : ''}`;
    default:
      return `[INITIALIZATION_FAILED${errorName ? ` / ${errorName}` : ''}] ${nativeMessage || 'Could not open the selected camera.'}`;
  }
}
