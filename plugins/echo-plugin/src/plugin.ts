/**
 * Echo 插件实现
 * 重复用户输入的简单插件
 */

import {
  PluginConfig,
  PluginContext,
  Message,
  CommandMessage,
  MessageType,
  TextMessage
} from '../../../src/core/type';
import { SimplePlugin } from '../../../src/plugin/base';

/**
 * Echo 插件类
 */
export class EchoPlugin extends SimplePlugin {
  constructor(config: PluginConfig, context: PluginContext) {
    super(config.id, config, context);
  }

  /**
   * 处理消息
   */
  async handleMessage(message: Message): Promise<void> {
    // 只处理文本消息
    if (message.type !== MessageType.TEXT) {
      return;
    }

    const textMessage = message as TextMessage;
    const prefix = this.getConfig<string>('prefix', 'Echo: ');

    // 创建回复消息
    const replyMessage: TextMessage = {
      id: this.generateMessageId(),
      timestamp: Date.now(),
      userId: 'echo-plugin',
      content: `${prefix}${textMessage.content}`,
      type: MessageType.TEXT
    };

    // 发送回复
    await this.emitEvent('message:response', {
      originalMessage: message,
      responseMessage: replyMessage
    });

    this.logger.debug('处理Echo消息', {
      originalContent: textMessage.content,
      replyContent: replyMessage.content
    });
  }

  /**
   * 处理命令
   */
  async handleCommand(command: CommandMessage): Promise<void> {
    const { command: cmd, args } = command;

    switch (cmd) {
      case 'echo':
      case 'repeat':
        await this.handleEchoCommand(command, args);
        break;

      default:
        // 不处理其他命令
        break;
    }
  }

  /**
   * 处理 echo 命令
   */
  private async handleEchoCommand(originalMessage: CommandMessage, args: string[]): Promise<void> {
    if (args.length === 0) {
      const helpMessage: TextMessage = {
        id: this.generateMessageId(),
        timestamp: Date.now(),
        userId: 'echo-plugin',
        content: '用法: /echo <要重复的文本>',
        type: MessageType.TEXT
      };

      await this.emitEvent('message:response', {
        originalMessage,
        responseMessage: helpMessage
      });
      return;
    }

    const textToEcho = args.join(' ');
    const prefix = this.getConfig<string>('prefix', 'Echo: ');

    const replyMessage: TextMessage = {
      id: this.generateMessageId(),
      timestamp: Date.now(),
      userId: 'echo-plugin',
      content: `${prefix}${textToEcho}`,
      type: MessageType.TEXT
    };

    await this.emitEvent('message:response', {
      originalMessage,
      responseMessage: replyMessage
    });

    this.logger.debug('处理Echo命令', {
      command: originalMessage.command,
      args,
      reply: replyMessage.content
    });
  }

  /**
   * 生成消息ID
   */
  private generateMessageId(): string {
    return `echo_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * 插件特定的初始化逻辑
   */
  protected async onInitialize(): Promise<void> {
    await super.onInitialize();

    this.logger.info('Echo插件初始化', {
      prefix: this.getConfig('prefix'),
      commands: this.getConfig('commands')
    });
  }

  /**
   * 插件特定的启动逻辑
   */
  protected async onStart(): Promise<void> {
    await super.onStart();

    this.logger.info('Echo插件已启动');
  }

  /**
   * 插件特定的停止逻辑
   */
  protected async onStop(): Promise<void> {
    await super.onStop();

    this.logger.info('Echo插件已停止');
  }

  /**
   * 插件特定的销毁逻辑
   */
  protected async onDestroy(): Promise<void> {
    await super.onDestroy();

    this.logger.info('Echo插件已销毁');
  }
}