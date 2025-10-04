/**
 * 控制台适配器实现
 */

import * as readline from 'readline';
import { exec } from 'child_process';
import { promisify } from 'util';
import { AbstractAdapter } from '../base';
import {
  AdapterId,
  Message,
  MessageType,
  TextMessage,
  CommandMessage,
  Logger,
  EventBus,
  AdapterError
} from '../../core/type';

const execAsync = promisify(exec);

import {
  ConsoleAdapterConfig,
  ConsoleAdapterState,
  ConsoleInputEvent,
  ConsoleAdapterEventType
} from './types';

import {
  ConsoleColorUtils,
  ConsoleFormatUtils,
  ConsoleInputParser,
  ConsoleAutoCompleteUtils,
  ConsoleHistoryUtils
} from './utils';

/**
 * 控制台适配器实现
 */
export class ConsoleAdapter extends AbstractAdapter {
  private readline?: readline.Interface;
  private messageHistory: Message[] = [];
  private inputHistory: string[] = [];
  private state: ConsoleAdapterState;

  constructor(
    id: AdapterId,
    config: ConsoleAdapterConfig,
    logger: Logger,
    eventBus?: EventBus
  ) {
    super(id, 'console', config, logger, eventBus);

    this.state = {
      isInputEnabled: false,
      isConnected: false,
      currentPrompt: config.settings.prompt || '> ',
      historyCount: 0,
      lastActivity: Date.now()
    };
  }

  // ==================== 生命周期实现 ====================

  /**
   * 初始化控制台适配器
   */
  protected async onInitialize(): Promise<void> {
    this.logger.info('初始化控制台适配器', {
      prompt: this.getSettings().prompt,
      enableColors: this.getSettings().enableColors,
      enableHistory: this.getSettings().enableHistory
    });

    // 验证配置
    this.validateConfiguration();

    // 初始化状态
    this.state.currentPrompt = this.getSettings().prompt || '> ';
  }

  /**
   * 连接控制台
   */
  protected async onConnect(): Promise<void> {
    this.logger.info('连接控制台输入');

    try {
      // 创建 readline 接口
      this.readline = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
        prompt: this.state.currentPrompt,
        historySize: this.getSettings().historySize || 100,
        completer: this.getSettings().enableAutoComplete ? this.createCompleter() : undefined
      });

      // 设置事件监听器
      this.setupReadlineHandlers();

      // 显示欢迎消息
      this.showWelcomeMessage();

      // 启用输入
      this.state.isInputEnabled = true;
      this.state.isConnected = true;
      this.readline.prompt();

      this.logger.info('控制台适配器连接成功');

    } catch (error) {
      this.state.isConnected = false;
      throw new AdapterError('控制台连接失败', this.id, { error });
    }
  }

  /**
   * 断开控制台连接
   */
  protected async onDisconnect(): Promise<void> {
    this.logger.info('断开控制台连接');

    this.state.isInputEnabled = false;
    this.state.isConnected = false;

    if (this.readline) {
      this.readline.close();
      this.readline = undefined;
    }

    this.logger.info('控制台适配器连接已断开');
  }

  /**
   * 发送消息到控制台
   */
  protected async onSendMessage(message: Message): Promise<void> {
    if (!this.readline || !this.state.isConnected) {
      throw new AdapterError('控制台未连接', this.id);
    }

    try {
      // 格式化并输出消息
      const formattedMessage = this.formatOutputMessage(message);

      // 清除当前行，输出消息，然后重新显示提示符
      this.clearCurrentLine();
      console.log(formattedMessage);

      if (this.state.isInputEnabled) {
        this.readline.prompt();
      }

      // 更新活动时间
      this.state.lastActivity = Date.now();

    } catch (error) {
      throw new AdapterError('发送消息到控制台失败', this.id, { error });
    }
  }

  /**
   * 销毁控制台适配器
   */
  protected async onDestroy(): Promise<void> {
    this.logger.info('销毁控制台适配器');

    if (this.readline) {
      this.readline.close();
      this.readline = undefined;
    }

    // 清理状态
    this.messageHistory = [];
    this.inputHistory = [];
    this.state.isInputEnabled = false;
    this.state.isConnected = false;
  }

  // ==================== 私有方法 ====================

  /**
   * 获取适配器设置
   */
  private getSettings() {
    return (this.config as ConsoleAdapterConfig).settings;
  }

  /**
   * 验证配置
   */
  private validateConfiguration(): void {
    const settings = this.getSettings();

    if (settings.historySize && (settings.historySize < 0 || settings.historySize > 10000)) {
      throw new AdapterError('历史记录大小必须在 0-10000 之间', this.id);
    }

    if (settings.commandPrefix && settings.commandPrefix.length > 5) {
      throw new AdapterError('命令前缀长度不能超过 5 个字符', this.id);
    }
  }

  /**
   * 设置 readline 事件处理器
   */
  private setupReadlineHandlers(): void {
    if (!this.readline) return;

    // 处理用户输入
    this.readline.on('line', async (input: string) => {
      await this.handleUserInput(input.trim());

      if (this.state.isInputEnabled && this.readline) {
        this.readline.prompt();
      }
    });

    // 处理 Ctrl+C
    this.readline.on('SIGINT', () => {
      this.handleExit();
    });

    // 处理关闭事件
    this.readline.on('close', () => {
      this.logger.info('控制台输入已关闭');
      this.state.isInputEnabled = false;
      this.state.isConnected = false;
    });

    // 处理错误
    this.readline.on('error', (error: Error) => {
      this.logger.error('控制台输入错误', error);
      this.emit('error', error);
    });

    // 处理历史记录
    this.readline.on('history', (history: string[]) => {
      this.inputHistory = history;
      this.state.historyCount = history.length;
    });
  }

  /**
   * 处理用户输入
   */
  private async handleUserInput(input: string): Promise<void> {
    if (!input) return;

    try {
      // 更新活动时间
      this.state.lastActivity = Date.now();

      // 解析输入
      const inputEvent = ConsoleInputParser.parseInput(
        input,
        this.getSettings().commandPrefix
      );

      // 添加到输入历史
      if (this.getSettings().enableHistory) {
        this.inputHistory = ConsoleHistoryUtils.addToHistory(
          this.inputHistory,
          input,
          this.getSettings().historySize
        );
        this.state.historyCount = this.inputHistory.length;
      }

      // 检查是否为退出命令
      if (this.isExitCommand(input)) {
        this.handleExit();
        return;
      }

      // 检查是否为内置命令
      if (inputEvent.isCommand && await this.handleBuiltinCommand(inputEvent)) {
        return;
      }

      // 创建消息对象
      const message = this.createMessageFromInput(inputEvent);

      // 添加到消息历史
      if (this.getSettings().enableHistory) {
        this.addToMessageHistory(message);
      }

      // 发送事件
      this.emitAdapterEvent(inputEvent.isCommand ? 'command' : 'input', inputEvent);

      // 处理接收到的消息
      await this.handleReceivedMessage(message);

    } catch (error) {
      this.logger.error('处理用户输入失败', error as Error, { input });
      this.showError(`处理输入失败: ${(error as Error).message}`);
    }
  }

  /**
   * 检查是否为退出命令
   */
  private isExitCommand(input: string): boolean {
    const exitCommands = this.getSettings().exitCommands || ['exit', 'quit', 'q'];
    return exitCommands.includes(input.toLowerCase());
  }

  /**
   * 处理内置命令
   */
  private async handleBuiltinCommand(inputEvent: ConsoleInputEvent): Promise<boolean> {
    if (!inputEvent.isCommand || !inputEvent.command) {
      return false;
    }

    const command = inputEvent.command.toLowerCase();

    switch (command) {
      case 'help':
        this.showHelp();
        return true;

      case 'status':
        this.showStatus();
        return true;

      case 'history':
        this.showHistory(inputEvent.args);
        return true;

      case 'clear':
        this.clearScreen();
        return true;

      case 'stats':
        this.showStats();
        return true;

      case 'exec':
      case 'run':
      case '$':
        await this.executeShellCommand(inputEvent.args);
        return true;

      case 'eval':
        await this.evaluateExpression(inputEvent.args);
        return true;

      default:
        return false;
    }
  }

  /**
   * 从用户输入创建消息对象
   */
  private createMessageFromInput(inputEvent: ConsoleInputEvent): Message {
    const messageId = `console_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    const userId = 'console_user';

    if (inputEvent.isCommand) {
      const commandMessage: CommandMessage = {
        id: messageId,
        timestamp: inputEvent.timestamp,
        userId,
        content: inputEvent.input,
        type: MessageType.COMMAND,
        command: inputEvent.command!,
        args: inputEvent.args || [],
        rawContent: inputEvent.input,
        metadata: {
          source: 'console',
          adapterId: this.id
        }
      };

      return commandMessage;
    } else {
      const textMessage: TextMessage = {
        id: messageId,
        timestamp: inputEvent.timestamp,
        userId,
        content: inputEvent.input,
        type: MessageType.TEXT,
        metadata: {
          source: 'console',
          adapterId: this.id
        }
      };

      return textMessage;
    }
  }

  /**
   * 添加消息到历史记录
   */
  private addToMessageHistory(message: Message): void {
    this.messageHistory.push(message);

    const maxSize = this.getSettings().historySize || 100;
    if (this.messageHistory.length > maxSize) {
      this.messageHistory = this.messageHistory.slice(-maxSize);
    }
  }

  /**
   * 格式化输出消息
   */
  private formatOutputMessage(message: Message): string {
    const settings = this.getSettings();

    switch (message.type) {
      case MessageType.COMMAND:
        return ConsoleFormatUtils.formatCommandMessage(
          message as CommandMessage,
          settings.enableColors
        );

      case MessageType.TEXT:
        return ConsoleFormatUtils.formatTextMessage(
          message as TextMessage,
          settings.enableColors
        );

      case MessageType.SYSTEM:
        return ConsoleFormatUtils.formatSystemMessage(
          message.content,
          settings.enableColors
        );

      default:
        const prefix = ConsoleColorUtils.createColoredPrefix(
          message.type.toUpperCase(),
          ConsoleColorUtils.getMessageTypeColor(message.type),
          settings.enableColors
        );
        const timestamp = ConsoleFormatUtils.formatTimestamp(
          message.timestamp,
          settings.timestampFormat
        );

        return `${prefix} ${timestamp} ${message.content}`;
    }
  }

  /**
   * 显示欢迎消息
   */
  private showWelcomeMessage(): void {
    const settings = this.getSettings();
    const welcomeMessage = settings.welcomeMessage ||
      '欢迎使用机器人框架控制台！输入消息或命令开始交互。';

    if (settings.enableColors) {
      console.log(ConsoleColorUtils.createSuccessText(welcomeMessage));
      console.log(ConsoleColorUtils.createInfoText(`命令前缀: ${settings.commandPrefix || '/'}`));
      console.log(ConsoleColorUtils.createInfoText(`退出命令: ${(settings.exitCommands || ['exit', 'quit', 'q']).join(', ')}`));
      console.log(ConsoleColorUtils.createInfoText('输入 "/help" 查看可用命令'));
    } else {
      console.log(welcomeMessage);
      console.log(`命令前缀: ${settings.commandPrefix || '/'}`);
      console.log(`退出命令: ${(settings.exitCommands || ['exit', 'quit', 'q']).join(', ')}`);
      console.log('输入 "/help" 查看可用命令');
    }
    console.log('');
  }

  /**
   * 显示帮助信息
   */
  private showHelp(): void {
    const settings = this.getSettings();
    const title = ConsoleFormatUtils.createTitle('控制台适配器帮助', 'CYAN', settings.enableColors);

    console.log(title);
    console.log('可用命令:');
    console.log('  /help       - 显示此帮助信息');
    console.log('  /status     - 显示适配器状态');
    console.log('  /history    - 显示命令历史');
    console.log('  /clear      - 清除屏幕');
    console.log('  /stats      - 显示统计信息');
    console.log('  /exec <cmd> - 执行Shell命令 (别名: /run, /$)');
    console.log('  /eval <exp> - 执行JavaScript表达式');
    console.log('  /exit       - 退出程序');
    console.log('\n示例:');
    console.log('  /exec ls -la');
    console.log('  /$ pwd');
    console.log('  /eval 1 + 2 * 3');
    console.log('');
  }

  /**
   * 显示状态信息
   */
  private showStatus(): void {
    const settings = this.getSettings();
    const stats = this.getStats();

    const title = ConsoleFormatUtils.createTitle('适配器状态', 'YELLOW', settings.enableColors);
    console.log(title);
    console.log(`适配器ID: ${this.id}`);
    console.log(`连接状态: ${this.state.isConnected ? '已连接' : '未连接'}`);
    console.log(`输入状态: ${this.state.isInputEnabled ? '启用' : '禁用'}`);
    console.log(`运行时间: ${Math.floor(stats.uptime / 1000)} 秒`);
    console.log(`消息发送: ${stats.messagesSent}`);
    console.log(`消息接收: ${stats.messagesReceived}`);
    console.log(`错误次数: ${stats.errors}`);
    console.log(`历史记录: ${this.state.historyCount} 条`);
    console.log('');
  }

  /**
   * 显示历史记录
   */
  private showHistory(args?: string[]): void {
    const settings = this.getSettings();
    const limit = args && args[0] ? parseInt(args[0]) : 10;

    const title = ConsoleFormatUtils.createTitle('命令历史', 'MAGENTA', settings.enableColors);
    console.log(title);

    if (this.inputHistory.length === 0) {
      console.log('暂无历史记录');
    } else {
      const recentHistory = this.inputHistory.slice(-limit);
      recentHistory.forEach((item, index) => {
        const lineNumber = this.inputHistory.length - limit + index + 1;
        console.log(`${lineNumber.toString().padStart(3)}: ${item}`);
      });
    }
    console.log('');
  }

  /**
   * 显示统计信息
   */
  private showStats(): void {
    const settings = this.getSettings();
    const historyStats = ConsoleHistoryUtils.getHistoryStats(this.inputHistory);

    const title = ConsoleFormatUtils.createTitle('统计信息', 'GREEN', settings.enableColors);
    console.log(title);
    console.log(`总输入次数: ${historyStats.total}`);
    console.log(`命令次数: ${historyStats.commands}`);
    console.log(`消息次数: ${historyStats.messages}`);
    console.log(`最常用命令: ${historyStats.mostUsed.join(', ') || '无'}`);
    console.log('');
  }

  /**
   * 执行Shell命令
   */
  private async executeShellCommand(args?: string[]): Promise<void> {
    if (!args || args.length === 0) {
      this.showError('请提供要执行的命令');
      return;
    }

    const command = args.join(' ');
    const settings = this.getSettings();
    const startTime = Date.now();

    try {
      console.log(ConsoleColorUtils.createInfoText(`执行命令: ${command}`));

      const { stdout, stderr } = await execAsync(command, {
        timeout: 30000, // 30秒超时
        maxBuffer: 1024 * 1024 * 10 // 10MB缓冲区
      });

      const duration = Date.now() - startTime;

      if (stdout) {
        console.log('\n' + ConsoleColorUtils.createSuccessText('输出:'));
        console.log(stdout.trim());
      }

      if (stderr) {
        console.log('\n' + ConsoleColorUtils.createWarningText('错误输出:'));
        console.log(stderr.trim());
      }

      console.log(ConsoleColorUtils.createInfoText(`\n✓ 完成 (${duration}ms)\n`));

    } catch (error: any) {
      const duration = Date.now() - startTime;
      console.log(ConsoleColorUtils.createErrorText(`\n✖ 命令执行失败 (${duration}ms)`));
      
      if (error.stdout) {
        console.log('\n' + ConsoleColorUtils.createSuccessText('输出:'));
        console.log(error.stdout.trim());
      }

      if (error.stderr) {
        console.log('\n' + ConsoleColorUtils.createErrorText('错误:'));
        console.log(error.stderr.trim());
      }

      if (error.code !== undefined) {
        console.log(ConsoleColorUtils.createErrorText(`退出码: ${error.code}\n`));
      }

      this.logger.error('Shell命令执行失败', error, { command });
    }
  }

  /**
   * 执行JavaScript表达式
   */
  private async evaluateExpression(args?: string[]): Promise<void> {
    if (!args || args.length === 0) {
      this.showError('请提供要执行的表达式');
      return;
    }

    const expression = args.join(' ');
    const settings = this.getSettings();
    const startTime = Date.now();

    try {
      console.log(ConsoleColorUtils.createInfoText(`执行表达式: ${expression}`));

      // 在安全的上下文中执行
      const result = eval(expression);
      const duration = Date.now() - startTime;

      console.log('\n' + ConsoleColorUtils.createSuccessText('结果:'));
      console.log(JSON.stringify(result, null, 2));
      console.log(ConsoleColorUtils.createInfoText(`\n✓ 完成 (${duration}ms)\n`));

    } catch (error: any) {
      const duration = Date.now() - startTime;
      console.log(ConsoleColorUtils.createErrorText(`\n✖ 表达式执行失败 (${duration}ms)`));
      console.log(ConsoleColorUtils.createErrorText(error.message + '\n'));
      this.logger.error('表达式执行失败', error, { expression });
    }
  }

  /**
   * 清除屏幕
   */
  private clearScreen(): void {
    console.clear();
    this.showWelcomeMessage();
  }

  /**
   * 显示错误消息
   */
  private showError(message: string): void {
    const settings = this.getSettings();
    const errorText = ConsoleFormatUtils.formatErrorMessage(
      new Error(message),
      settings.enableColors
    );
    console.log(errorText);
  }

  /**
   * 清除当前行
   */
  private clearCurrentLine(): void {
    if (this.readline) {
      this.readline.write('\r\x1b[K');
    }
  }

  /**
   * 处理退出
   */
  private handleExit(): void {
    this.logger.info('用户请求退出控制台');

    const settings = this.getSettings();
    if (settings.enableColors) {
      console.log(ConsoleColorUtils.createWarningText('再见！'));
    } else {
      console.log('再见！');
    }

    this.state.isInputEnabled = false;

    // 发送退出事件
    this.emitAdapterEvent('exit', { timestamp: Date.now() });

    // 优雅关闭
    setTimeout(() => {
      process.exit(0);
    }, 100);
  }

  /**
   * 创建自动完成器
   */
  private createCompleter(): (line: string) => [string[], string] {
    const settings = this.getSettings();
    const commands = settings.autoCompleteCommands || [];

    return (line: string): [string[], string] => {
      const completions = ConsoleAutoCompleteUtils.getCompletions(
        line,
        commands,
        settings.commandPrefix
      );

      return [completions, line];
    };
  }

  /**
   * 发送适配器事件
   */
  private emitAdapterEvent(eventType: ConsoleAdapterEventType, data: any): void {
    this.emit(eventType, data);
  }

  // ==================== 公共方法 ====================

  /**
   * 获取消息历史
   */
  getMessageHistory(limit?: number): Message[] {
    if (!this.getSettings().enableHistory) {
      return [];
    }

    if (limit && limit > 0) {
      return this.messageHistory.slice(-limit);
    }

    return [...this.messageHistory];
  }

  /**
   * 获取输入历史
   */
  getInputHistory(limit?: number): string[] {
    if (!this.getSettings().enableHistory) {
      return [];
    }

    if (limit && limit > 0) {
      return this.inputHistory.slice(-limit);
    }

    return [...this.inputHistory];
  }

  /**
   * 清除消息历史
   */
  clearMessageHistory(): void {
    this.messageHistory = [];
    this.logger.info('控制台消息历史已清除');
  }

  /**
   * 清除输入历史
   */
  clearInputHistory(): void {
    this.inputHistory = [];
    this.state.historyCount = 0;
    this.logger.info('控制台输入历史已清除');
  }

  /**
   * 设置提示符
   */
  setPrompt(prompt: string): void {
    this.state.currentPrompt = prompt;
    if (this.readline) {
      this.readline.setPrompt(prompt);
    }
    (this.config as ConsoleAdapterConfig).settings.prompt = prompt;
  }

  /**
   * 暂停输入
   */
  pauseInput(): void {
    this.state.isInputEnabled = false;
    if (this.readline) {
      this.readline.pause();
    }
  }

  /**
   * 恢复输入
   */
  resumeInput(): void {
    this.state.isInputEnabled = true;
    if (this.readline) {
      this.readline.resume();
      this.readline.prompt();
    }
  }

  /**
   * 获取适配器状态
   */
  getAdapterState(): ConsoleAdapterState {
    return { ...this.state };
  }
}

export default ConsoleAdapter;