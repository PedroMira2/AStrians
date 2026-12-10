const roots = new Map<string, HTMLElement>();

/**
 * Portals live outside #root: the app root is marked `inert` while a modal is
 * open, which would otherwise disable the modal itself.
 */
function getOrCreateRoot(id: string): HTMLElement {
  const cached = roots.get(id);
  if (cached?.isConnected) return cached;

  const existing = document.getElementById?.(id) ?? null;
  const element = existing ?? document.createElement('div');
  if (!existing) {
    element.id = id;
    document.body.appendChild(element);
  }
  roots.set(id, element);
  return element;
}

export const getModalRoot = (): HTMLElement => getOrCreateRoot('nx-modal-root');
export const getToastRoot = (): HTMLElement => getOrCreateRoot('nx-toast-root');
