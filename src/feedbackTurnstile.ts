type Turnstile = {
  render(element: HTMLElement, options: {
    sitekey: string;
    action: string;
    language: string;
    size: 'compact' | 'flexible';
    callback(token: string): void;
    'expired-callback'(): void;
    'error-callback'(): void;
  }): string;
  remove(id: string): void;
  reset(id: string): void;
};

let pending: Promise<Turnstile> | undefined;

// Don't load third-party code until the reader previews a report.
export function loadTurnstile() {
  return pending ??= new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    const fail = () => {
      clearTimeout(timeout);
      script.remove();
      pending = undefined;
      reject(new Error('Turnstile unavailable'));
    };
    const timeout = setTimeout(fail, 15000);
    script.onerror = fail;
    script.onload = () => {
      clearTimeout(timeout);
      const api = (window as Window & { turnstile?: Turnstile }).turnstile;
      if (api) resolve(api);
      else fail();
    };
    document.head.append(script);
  });
}
