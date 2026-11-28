export interface QbittorrentTorrent {
  hash: string;
  name: string;
  state: string;
  progress: number;
  size: number;
  dlspeed: number;
  eta: number;
  category: string;
  save_path: string;
}

export interface QbittorrentClientConfig {
  baseUrl: string;
  username: string;
  password: string;
}

/**
 * Minimal HTTP client for qBittorrent WebUI API v2.
 */
export class QbittorrentClient {
  private readonly baseUrl: string;
  private readonly username: string;
  private readonly password: string;
  private sessionCookie: string | null = null;
  private authBypassed = false;

  constructor(config: QbittorrentClientConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
    this.username = config.username;
    this.password = config.password;
  }

  /**
   * Authenticates against `/api/v2/auth/login` and stores the session cookie
   * (`SID` on <=5.1 or `QBT_SID_<port>` on >=5.2).
   */
  async login(): Promise<void> {
    this.sessionCookie = null;
    this.authBypassed = false;

    const body = new URLSearchParams({
      username: this.username,
      password: this.password,
    });

    const response = await fetch(`${this.baseUrl}/api/v2/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Referer: this.baseUrl,
        Origin: this.baseUrl,
      },
      body: body.toString(),
    });

    const text = (await response.text()).trim();
    const isSuccess =
      response.status === 204 || (response.ok && text === 'Ok.');

    if (!isSuccess) {
      throw new Error(
        `Error al iniciar sesión en qBittorrent (HTTP ${response.status}): ${text || 'respuesta vacía'}`
      );
    }

    const setCookies =
      typeof response.headers.getSetCookie === 'function'
        ? response.headers.getSetCookie()
        : [response.headers.get('set-cookie') ?? ''];

    for (const cookieHeader of setCookies) {
      const match = cookieHeader.match(/((?:QBT_)?SID(?:_[^=]+)?=[^;]+)/i);
      if (match?.[1]) {
        this.sessionCookie = match[1];
        return;
      }
    }

    // Si devolvió 204 sin cookie, puede estar en modo bypass para localhost
    if (response.status === 204) {
      this.authBypassed = true;
    }
  }

  /**
   * Fetches torrents from `/api/v2/torrents/info`, re-authenticating once on HTTP 403.
   */
  async getTorrents(): Promise<QbittorrentTorrent[]> {
    if (!this.sessionCookie && !this.authBypassed) {
      await this.login();
    }

    let response = await this.fetchTorrentsInfo();

    if (response.status === 403) {
      await this.login();
      response = await this.fetchTorrentsInfo();
    }

    if (!response.ok) {
      throw new Error(
        `Error al consultar torrents en qBittorrent (HTTP ${response.status})`
      );
    }

    return (await response.json()) as QbittorrentTorrent[];
  }

  private async fetchTorrentsInfo(): Promise<Response> {
    const headers: Record<string, string> = {
      Referer: this.baseUrl,
      Origin: this.baseUrl,
    };
    if (this.sessionCookie) {
      headers.Cookie = this.sessionCookie;
    }

    return fetch(`${this.baseUrl}/api/v2/torrents/info`, {
      method: 'GET',
      headers,
    });
  }
}
