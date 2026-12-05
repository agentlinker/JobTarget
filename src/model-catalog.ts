import type { CatalogEntry } from './catalog-limits';
import { invoke } from '@tauri-apps/api/core';
import type { ModelProfile } from './core/model-settings';

export function supportsCatalog(profile: ModelProfile) {
  return profile.hasKey
    && (profile.protocol === 'openai-responses' || profile.protocol === 'openai-chat');
}

const requests = new Map<string, Promise<string[]>>();
export function loadCatalog(profile: ModelProfile, refresh = false) {
  const key = JSON.stringify([profile.id, profile.version]);
  const pending = requests.get(key);
  if (pending) return pending;
  const request = invoke<string[]>('openai_model_catalog', { id: profile.id, version: profile.version, refresh })
    .finally(() => requests.delete(key));
  requests.set(key, request);
  return request;
}

export function selectCatalogModel(profile: ModelProfile, model: string) {
  return invoke<ModelProfile>('model_command', {action: 'selectCatalogModel',
    input: {id: profile.id, expectedVersion: profile.version, model}, operationId: crypto.randomUUID()});
}

export function refreshCatalog(profile:ModelProfile){
  return invoke<CatalogEntry[]>('openai_model_catalog',{id:profile.id,version:profile.version,refresh:true,details:true});
}

export function previewCatalog(baseUrl: string, protocol: string, key: string) {
  return invoke<CatalogEntry[]>('preview_model_catalog', {baseUrl, protocol, key});
}
