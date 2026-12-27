/**
 * Independent Preview state representing the staged next scene.
 * Modifying Preview never mutates live Program output.
 */
export class PreviewManager {
  private activeSceneId: string | null;

  constructor(initialSceneId: string | null = null) {
    this.activeSceneId = initialSceneId;
  }

  getActiveSceneId(): string | null {
    return this.activeSceneId;
  }

  setActiveSceneId(sceneId: string | null): string | null {
    this.activeSceneId = sceneId;
    return this.activeSceneId;
  }
}
