import { messageStores } from '@open-pencil/vue/i18n'

import { tauriFetch } from '@/app/tauri/http'

import {
  startSignIn,
  type SignIn,
  type SignInCallback,
  type SignInFailure
} from '../sign-in/attempt'
import { loopbackCallback } from '../sign-in/loopback'
import type { ChatGPTCredential } from './credential'
import { chatGPTAuthorizationURL, exchangeChatGPTCode } from './oauth'

export type ChatGPTSignInFailure = SignInFailure | 'port-in-use'
export type ChatGPTSignIn = SignIn<ChatGPTCredential, 'port-in-use'>

async function chatGPTCallback(
  state: string
): Promise<SignInCallback | { failure: 'port-in-use' }> {
  const ai = messageStores.ai.get()
  // The browser shows these after the redirect, so they come in the app's language.
  const pages = {
    signedIn: ai.aiSetupChatGPTCallbackSignedIn,
    cancelled: ai.aiSetupChatGPTCallbackCancelled,
    stale: ai.aiSetupChatGPTCallbackStale
  }
  try {
    return await loopbackCallback('chatgpt', state, pages)
  } catch (error) {
    if (error === 'port-in-use') return { failure: 'port-in-use' }
    throw error
  }
}

/** Signs in to ChatGPT in the system browser; the browser app cannot receive the redirect. */
export function signInWithChatGPT(signal: AbortSignal): ChatGPTSignIn {
  return startSignIn({
    signal,
    callback: chatGPTCallback,
    authorizationURL: chatGPTAuthorizationURL,
    exchange: (code, verifier) => exchangeChatGPTCode(code, verifier, tauriFetch)
  })
}
