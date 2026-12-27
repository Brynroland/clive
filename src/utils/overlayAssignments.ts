import { CameraSource, OverlayButtonAssignment } from '../types/broadcast';

export function isAssignedImageOverlay(
  cameraId: string | null | undefined,
  cameras: CameraSource[],
  assignments: Array<OverlayButtonAssignment | null>
): boolean {
  if (!cameraId) return false;
  return (
    cameras.some((camera) => camera.id === cameraId && camera.kind === 'image') &&
    assignments.some((assignment) => assignment?.kind === 'image' && assignment.id === cameraId)
  );
}
