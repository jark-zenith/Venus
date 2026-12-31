import { useEffect } from "react";
import { Conversation } from "@elevenlabs/client";
import { useRouter } from "@/app/router";

declare global {
  interface Window {
    __VENUS_CHAT_WIDGET_LOADED__?: boolean;
    __VENUS_CHAT_WIDGET_LOADING__?: boolean;
    VENUS_CHAT_WIDGET_INIT__?: () => void;
    VENUS_CHAT_WIDGET_DESTROY__?: () => void;
    VENUS_ELEVENLABS_CONVERSATION__?: typeof Conversation;
  }
}

/**
 * Loads the shared public Ivy widget on both React and legacy public routes.
 * The SDK is exposed before the widget can initialise its live voice controls.
 */
export function IvyWidgetLoader() {
  const { pathname } = useRouter();

  useEffect(() => {
    window.VENUS_ELEVENLABS_CONVERSATION__ = Conversation;

    if (pathname.startsWith("/admin") || pathname.startsWith("/venus-city/world")) {
      window.VENUS_CHAT_WIDGET_DESTROY__?.();
      return;
    }

    if (window.VENUS_CHAT_WIDGET_INIT__) {
      window.VENUS_CHAT_WIDGET_INIT__();
      return;
    }

    const existing = document.querySelector<HTMLScriptElement>('script[data-venus-chat-widget="true"]');
    if (existing) {
      if (window.__VENUS_CHAT_WIDGET_LOADING__) {
        existing.addEventListener("load", () => window.VENUS_CHAT_WIDGET_INIT__?.(), { once: true });
      }
      return;
    }

    if (window.__VENUS_CHAT_WIDGET_LOADING__) return;

    window.__VENUS_CHAT_WIDGET_LOADING__ = true;
    const script = document.createElement("script");
    script.src = "/assets/js/chat-widget.js?v=ivy-live-20261231";
    script.async = true;
    script.dataset.venusChatWidget = "true";
    script.onload = () => {
      window.__VENUS_CHAT_WIDGET_LOADING__ = false;
      window.__VENUS_CHAT_WIDGET_LOADED__ = true;
      window.VENUS_CHAT_WIDGET_INIT__?.();
    };
    script.onerror = () => {
      window.__VENUS_CHAT_WIDGET_LOADING__ = false;
      window.__VENUS_CHAT_WIDGET_LOADED__ = false;
    };
    document.head.appendChild(script);
  }, [pathname]);

  return null;
}
