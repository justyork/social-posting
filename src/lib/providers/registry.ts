import type { SocialProvider } from '@/lib/providers/types';
import { twitterProvider } from '@/lib/providers/twitter/provider';

const providers = new Map<string, SocialProvider>([[twitterProvider.providerId, twitterProvider]]);

export function getProvider(providerId: string): SocialProvider {
  const provider = providers.get(providerId);
  if (!provider) {
    throw new Error(`Unknown provider: ${providerId}`);
  }
  return provider;
}

export function listProviders(): SocialProvider[] {
  return [...providers.values()];
}
