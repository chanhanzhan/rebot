/**
 * HTTP传输层实现
 * 支持HTTP/HTTPS、WebSocket等基于HTTP的通信协议
 */

import * as http from 'http';
import * as https from 'https';
import * as WebSocket from 'ws';
import { Logger } from '../../core/type';
import {
  AbstractTransport,
  TransportType,
  TransportConfig,
  TransportMessage,
  TransportStatus
} from '../abstract/transport';

/**
 * HTTP传输层配置
 */
export interface HttpTransportConfig extends TransportConfig {
  type: TransportType.HTTP | TransportType.WEBSOCKET;
  mode: 'server' | 'client';

  // 服务器模式配置
  server?: {
    host: string;
    port: number;
    ssl?: {
      enabled: boolean;
      cert?: string;
      key?: string;
      ca?: string;
    };
    cors?: {
      enabled: boolean;
      origin?: string | string[];
      methods?: string[];
      headers?: string[];
    };
    middleware?: {
      bodyParser?: boolean;
      compression?: boolean;
      rateLimit?: {
        windowMs: number;
        max: number;
      };
    };
  };

  // 客户端模式配置
  client?: {
    baseUrl: string;
    headers?: Record<string, string>;
    auth?: {
      type: 'bearer' | 'basic' | 'custom';
      token?: string;
      username?: string;
      password?: string;
      custom?: Record<string, string>;
    };
    proxy?: {
      host: string;
      port: number;
      auth?: {
        username: string;
        password: string;
      };
    };
  };

  // WebSocket特定配置
  websocket?: {
    path?: string;
    protocols?: string[];
    pingInterval?: number;
    pongTimeout?: number;
    maxPayload?: number;
  };

  // HTTP特定配置
  http?: {
    endpoints?: {
      receive?: string;
      send?: string;
      status?: string;
    };
    methods?: {
      receive?: 'GET' | 'POST' | 'PUT' | 'PATCH';
      send?: 'GET' | 'POST' | 'PUT' | 'PATCH';
    };
    polling?: {
      enabled: boolean;
      interval: number;
      timeout: number;
    };
  };
}

/**
 * HTTP传输层实现
 */
export class HttpTransport extends AbstractTransport {
  private server?: http.Server | https.Server;
  private wsServer?: WebSocket.Server;
  private wsClient?: WebSocket;
  private httpClient?: http.Agent | https.Agent;
  private pollingTimer?: NodeJS.Timeout;
  private messageQueue: TransportMessage[] = [];

  constructor(config: HttpTransportConfig, logger: Logger) {
    super(config.type, config, logger);
    this.validateConfig();
  }

  get httpConfig(): HttpTransportConfig {
    return this.config as HttpTransportConfig;
  }

  /**
   * 连接HTTP传输层
   */
  protected async onConnect(): Promise<void> {
    const config = this.httpConfig;

    if (config.mode === 'server') {
      await this.startServer();
    } else {
      await this.connectClient();
    }
  }

  /**
   * 断开HTTP传输层连接
   */
  protected async onDisconnect(): Promise<void> {
    // 停止轮询
    if (this.pollingTimer) {
      clearInterval(this.pollingTimer);
      this.pollingTimer = undefined;
    }

    // 关闭WebSocket连接
    if (this.wsClient) {
      this.wsClient.close();
      this.wsClient = undefined;
    }

    if (this.wsServer) {
      this.wsServer.close();
      this.wsServer = undefined;
    }

    // 关闭HTTP服务器
    if (this.server) {
      return new Promise((resolve) => {
        this.server!.close(() => {
          this.server = undefined;
          resolve();
        });
      });
    }
  }

  /**
   * 发送消息
   */
  protected async onSend(message: TransportMessage): Promise<void> {
    const config = this.httpConfig;

    if (this.type === TransportType.WEBSOCKET) {
      await this.sendWebSocketMessage(message);
    } else {
      if (config.mode === 'server') {
        // 服务器模式：将消息加入队列，等待客户端轮询
        this.messageQueue.push(message);
      } else {
        // 客户端模式：直接发送HTTP请求
        await this.sendHttpMessage(message);
      }
    }
  }

  // ==================== 私有方法 ====================

  /**
   * 验证配置
   */
  private validateConfig(): void {
    const config = this.httpConfig;

    if (!config.mode || !['server', 'client'].includes(config.mode)) {
      throw new Error('HTTP传输层模式必须是server或client');
    }

    if (config.mode === 'server' && !config.server) {
      throw new Error('服务器模式需要server配置');
    }

    if (config.mode === 'client' && !config.client) {
      throw new Error('客户端模式需要client配置');
    }
  }

  /**
   * 启动HTTP服务器
   */
  private async startServer(): Promise<void> {
    const config = this.httpConfig.server!;

    return new Promise((resolve, reject) => {
      // 创建HTTP或HTTPS服务器
      if (config.ssl?.enabled) {
        const options = {
          cert: config.ssl.cert,
          key: config.ssl.key,
          ca: config.ssl.ca
        };
        this.server = https.createServer(options, this.handleHttpRequest.bind(this));
      } else {
        this.server = http.createServer(this.handleHttpRequest.bind(this));
      }

      // 设置WebSocket服务器（如果需要）
      if (this.type === TransportType.WEBSOCKET) {
        this.wsServer = new WebSocket.Server({
          server: this.server,
          path: this.httpConfig.websocket?.path || '/ws'
        });
        this.setupWebSocketServer();
      }

      this.server.listen(config.port, config.host, () => {
        this.logger.info('HTTP服务器启动成功', {
          host: config.host,
          port: config.port,
          ssl: config.ssl?.enabled || false,
          websocket: this.type === TransportType.WEBSOCKET
        });
        resolve();
      });

      this.server.on('error', (error) => {
        this.logger.error('HTTP服务器启动失败', error);
        reject(error);
      });
    });
  }

  /**
   * 连接HTTP客户端
   */
  private async connectClient(): Promise<void> {
    const config = this.httpConfig.client!;

    if (this.type === TransportType.WEBSOCKET) {
      await this.connectWebSocketClient();
    } else {
      // HTTP客户端模式
      const url = new URL(config.baseUrl);
      const isHttps = url.protocol === 'https:';

      this.httpClient = isHttps ? new https.Agent() : new http.Agent();

      // 启动轮询（如果启用）
      if (this.httpConfig.http?.polling?.enabled) {
        this.startPolling();
      }

      this.logger.info('HTTP客户端连接成功', {
        baseUrl: config.baseUrl,
        polling: this.httpConfig.http?.polling?.enabled || false
      });
    }
  }

  /**
   * 连接WebSocket客户端
   */
  private async connectWebSocketClient(): Promise<void> {
    const config = this.httpConfig.client!;

    return new Promise((resolve, reject) => {
      const wsUrl = config.baseUrl.replace(/^http/, 'ws');
      const protocols = this.httpConfig.websocket?.protocols;

      this.wsClient = new WebSocket(wsUrl, protocols);

      this.wsClient.on('open', () => {
        this.logger.info('WebSocket客户端连接成功', { url: wsUrl });
        this.setupWebSocketClient();
        resolve();
      });

      this.wsClient.on('error', (error) => {
        this.logger.error('WebSocket客户端连接失败', error);
        reject(error);
      });
    });
  }

  /**
   * 设置WebSocket服务器
   */
  private setupWebSocketServer(): void {
    if (!this.wsServer) return;

    this.wsServer.on('connection', (ws: WebSocket) => {
      this.logger.info('WebSocket客户端连接');

      ws.on('message', (data: WebSocket.Data) => {
        this.handleWebSocketMessage(data);
      });

      ws.on('close', () => {
        this.logger.info('WebSocket客户端断开连接');
      });

      ws.on('error', (error) => {
        this.logger.error('WebSocket连接错误', error);
      });
    });
  }

  /**
   * 设置WebSocket客户端
   */
  private setupWebSocketClient(): void {
    if (!this.wsClient) return;

    this.wsClient.on('message', (data: WebSocket.Data) => {
      this.handleWebSocketMessage(data);
    });

    this.wsClient.on('close', () => {
      this.logger.info('WebSocket服务器连接断开');
      this._status = TransportStatus.DISCONNECTED;
      this.emit('disconnected');
    });

    this.wsClient.on('error', (error) => {
      this.logger.error('WebSocket客户端错误', error);
      this._status = TransportStatus.ERROR;
      this.emit('error', error);
    });

    // 设置心跳
    const pingInterval = this.httpConfig.websocket?.pingInterval || 30000;
    setInterval(() => {
      if (this.wsClient?.readyState === WebSocket.OPEN) {
        this.wsClient.ping();
      }
    }, pingInterval);
  }

  /**
   * 处理HTTP请求
   */
  private handleHttpRequest(req: http.IncomingMessage, res: http.ServerResponse): void {
    const config = this.httpConfig;
    const url = new URL(req.url || '/', `http://${req.headers.host}`);

    // 处理CORS
    if (config.server?.cors?.enabled) {
      this.handleCors(req, res);
    }

    // 路由处理
    if (req.method === 'POST' && url.pathname === (config.http?.endpoints?.receive || '/receive')) {
      this.handleReceiveRequest(req, res);
    } else if (req.method === 'GET' && url.pathname === (config.http?.endpoints?.send || '/send')) {
      this.handleSendRequest(req, res);
    } else if (req.method === 'GET' && url.pathname === (config.http?.endpoints?.status || '/status')) {
      this.handleStatusRequest(req, res);
    } else {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not Found' }));
    }
  }

  /**
   * 处理CORS
   */
  private handleCors(req: http.IncomingMessage, res: http.ServerResponse): void {
    const config = this.httpConfig.server?.cors;
    if (!config) return;

    const origin = req.headers.origin;
    if (config.origin) {
      if (Array.isArray(config.origin)) {
        if (origin && config.origin.includes(origin)) {
          res.setHeader('Access-Control-Allow-Origin', origin);
        }
      } else {
        res.setHeader('Access-Control-Allow-Origin', config.origin);
      }
    }

    if (config.methods) {
      res.setHeader('Access-Control-Allow-Methods', config.methods.join(', '));
    }

    if (config.headers) {
      res.setHeader('Access-Control-Allow-Headers', config.headers.join(', '));
    }
  }

  /**
   * 处理接收请求
   */
  private handleReceiveRequest(req: http.IncomingMessage, res: http.ServerResponse): void {
    let body = '';

    req.on('data', (chunk) => {
      body += chunk.toString();
    });

    req.on('end', () => {
      try {
        const data = JSON.parse(body);
        const transportMessage: TransportMessage = {
          id: this.generateMessageId(),
          timestamp: Date.now(),
          data,
          headers: req.headers as Record<string, string>,
          metadata: {
            transport: 'http',
            method: req.method,
            url: req.url
          }
        };

        this.handleReceivedMessage(transportMessage);

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, messageId: transportMessage.id }));

      } catch (error) {
        this.logger.error('处理HTTP接收请求失败', error as Error);
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Invalid JSON' }));
      }
    });
  }

  /**
   * 处理发送请求（轮询）
   */
  private handleSendRequest(req: http.IncomingMessage, res: http.ServerResponse): void {
    const messages = this.messageQueue.splice(0); // 取出所有消息

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ messages }));
  }

  /**
   * 处理状态请求
   */
  private handleStatusRequest(req: http.IncomingMessage, res: http.ServerResponse): void {
    const stats = this.getStats();

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      status: this.status,
      stats,
      queueSize: this.messageQueue.length
    }));
  }

  /**
   * 发送WebSocket消息
   */
  private async sendWebSocketMessage(message: TransportMessage): Promise<void> {
    const ws = this.wsClient || this.getActiveWebSocketConnection();
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      throw new Error('WebSocket连接不可用');
    }

    return new Promise((resolve, reject) => {
      const data = JSON.stringify(message);
      ws.send(data, (error) => {
        if (error) {
          reject(error);
        } else {
          resolve();
        }
      });
    });
  }

  /**
   * 发送HTTP消息
   */
  private async sendHttpMessage(message: TransportMessage): Promise<void> {
    const config = this.httpConfig.client!;
    const url = new URL(config.baseUrl);
    const endpoint = this.httpConfig.http?.endpoints?.send || '/send';
    const method = this.httpConfig.http?.methods?.send || 'POST';

    return new Promise((resolve, reject) => {
      const options: http.RequestOptions = {
        hostname: url.hostname,
        port: url.port || (url.protocol === 'https:' ? 443 : 80),
        path: endpoint,
        method,
        headers: {
          'Content-Type': 'application/json',
          ...config.headers
        },
        agent: this.httpClient
      };

      // 添加认证头
      if (config.auth) {
        this.addAuthHeaders(options, config.auth);
      }

      const req = (url.protocol === 'https:' ? https : http).request(options, (res) => {
        let responseData = '';

        res.on('data', (chunk) => {
          responseData += chunk;
        });

        res.on('end', () => {
          if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
            resolve();
          } else {
            reject(new Error(`HTTP请求失败: ${res.statusCode} ${responseData}`));
          }
        });
      });

      req.on('error', (error) => {
        reject(error);
      });

      req.write(JSON.stringify(message));
      req.end();
    });
  }

  /**
   * 处理WebSocket消息
   */
  private handleWebSocketMessage(data: WebSocket.Data): void {
    try {
      const messageData = JSON.parse(data.toString());
      const transportMessage: TransportMessage = {
        id: this.generateMessageId(),
        timestamp: Date.now(),
        data: messageData,
        headers: {},
        metadata: {
          transport: 'websocket'
        }
      };

      this.handleReceivedMessage(transportMessage);

    } catch (error) {
      this.logger.error('处理WebSocket消息失败', error as Error);
    }
  }

  /**
   * 启动轮询
   */
  private startPolling(): void {
    const config = this.httpConfig.http?.polling;
    if (!config?.enabled) return;

    this.pollingTimer = setInterval(async () => {
      try {
        await this.pollMessages();
      } catch (error) {
        this.logger.error('轮询消息失败', error as Error);
      }
    }, config.interval);
  }

  /**
   * 轮询消息
   */
  private async pollMessages(): Promise<void> {
    const config = this.httpConfig.client!;
    const url = new URL(config.baseUrl);
    const endpoint = this.httpConfig.http?.endpoints?.receive || '/receive';

    return new Promise((resolve, reject) => {
      const options: http.RequestOptions = {
        hostname: url.hostname,
        port: url.port || (url.protocol === 'https:' ? 443 : 80),
        path: endpoint,
        method: 'GET',
        headers: config.headers,
        agent: this.httpClient,
        timeout: this.httpConfig.http?.polling?.timeout || 5000
      };

      if (config.auth) {
        this.addAuthHeaders(options, config.auth);
      }

      const req = (url.protocol === 'https:' ? https : http).request(options, (res) => {
        let responseData = '';

        res.on('data', (chunk) => {
          responseData += chunk;
        });

        res.on('end', () => {
          try {
            const response = JSON.parse(responseData);
            if (response.messages && Array.isArray(response.messages)) {
              response.messages.forEach((message: any) => {
                this.handleReceivedMessage(message);
              });
            }
            resolve();
          } catch (error) {
            reject(error);
          }
        });
      });

      req.on('error', (error) => {
        reject(error);
      });

      req.end();
    });
  }

  /**
   * 添加认证头
   */
  private addAuthHeaders(options: http.RequestOptions, auth: NonNullable<HttpTransportConfig['client']>['auth']): void {
    if (!auth || !options.headers) return;

    switch (auth.type) {
      case 'bearer':
        if (auth.token) {
          options.headers['Authorization'] = `Bearer ${auth.token}`;
        }
        break;
      case 'basic':
        if (auth.username && auth.password) {
          const credentials = Buffer.from(`${auth.username}:${auth.password}`).toString('base64');
          options.headers['Authorization'] = `Basic ${credentials}`;
        }
        break;
      case 'custom':
        if (auth.custom) {
          Object.assign(options.headers, auth.custom);
        }
        break;
    }
  }

  /**
   * 获取活跃的WebSocket连接
   */
  private getActiveWebSocketConnection(): WebSocket | undefined {
    if (this.wsServer) {
      // 返回第一个活跃的连接
      for (const client of this.wsServer.clients) {
        if (client.readyState === WebSocket.OPEN) {
          return client;
        }
      }
    }
    return undefined;
  }

  /**
   * 生成消息ID
   */
  private generateMessageId(): string {
    return `http_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }
}

/**
 * HTTP传输层工厂
 */
export class HttpTransportFactory {
  static async create(config: HttpTransportConfig, logger: Logger): Promise<HttpTransport> {
    return new HttpTransport(config, logger);
  }

  static getSupportedTypes(): TransportType[] {
    return [TransportType.HTTP, TransportType.WEBSOCKET];
  }

  static validateConfig(config: HttpTransportConfig): boolean {
    if (![TransportType.HTTP, TransportType.WEBSOCKET].includes(config.type)) {
      return false;
    }

    if (!config.mode || !['server', 'client'].includes(config.mode)) {
      return false;
    }

    if (config.mode === 'server') {
      return !!(config.server?.host && config.server?.port);
    } else {
      return !!config.client?.baseUrl;
    }
  }
}

export default HttpTransport;