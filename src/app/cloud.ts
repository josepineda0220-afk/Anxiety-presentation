/** The Firebase side of the app, which loads in its own chunk after the first paint. */
export const loadCloud = () => import('../sync/cloudSync')
export const loadLibrary = () => import('../sync/library')
export const loadModels = () => import('../sync/models')
export const loadInvites = () => import('../sync/invites')
export const loadPresence = () => import('../sync/presence')
