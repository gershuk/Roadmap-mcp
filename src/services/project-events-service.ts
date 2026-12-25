import { storage } from '../storage/index.js';

export type ProjectChangeSubscription = (listener: (projectId: string) => void) => () => void;

/**
 * Project Events Service - exposes project change subscriptions to interface layers
 */
export const ProjectEventsService = {
  subscribe(listener: (projectId: string) => void): () => void {
    return storage.subscribeToProjectChanges(listener);
  },
};
