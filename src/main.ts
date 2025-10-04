import { FrameworkManager, createFramework } from './core/framework';
import { getLogger } from './logger/loader';

/**
 * 框架主入口文件
 * 负责初始化和启动整个框架
 */

let frameworkInstance: FrameworkManager | null = null;
let isFrameworkInitialized = false;
let isShuttingDown = false;

/**
 * 初始化框架
 */
export async function initializeFramework(): Promise<FrameworkManager> {
  if (isFrameworkInitialized && frameworkInstance) {
    return frameworkInstance;
  }

  let tempLogger: any = null;

  try {
    // 创建框架实例
    frameworkInstance = createFramework();

    // 只监听关键阶段
    const keyPhases = ['CONFIG', 'LOGGER', 'ADAPTER_LOADER', 'PLUGIN_LOADER'];
    frameworkInstance.on('phase:update', (status: any) => {
      if (keyPhases.includes(status.phase) && status.status === 'completed') {
        const phaseNames: Record<string, string> = {
          CONFIG: '配置',
          LOGGER: '日志',
          ADAPTER_LOADER: '适配器',
          PLUGIN_LOADER: '插件'
        };
        
        // 在日志系统初始化后使用日志，初始化前使用控制台
        if (frameworkInstance && frameworkInstance.logger) {
          frameworkInstance.logger.info(`${phaseNames[status.phase] || status.phase} 加载完成`);
          tempLogger = frameworkInstance.logger;
        } else {
          console.log(`  ✓ ${phaseNames[status.phase] || status.phase} 加载完成`);
        }
      }
    });

    // 初始化框架
    await frameworkInstance.initialize();

    isFrameworkInitialized = true;
    return frameworkInstance;

  } catch (error) {
    if (tempLogger) {
      tempLogger.error('初始化失败', error as Error);
    } else {
      console.error('✖ 初始化失败:', (error as Error).message);
    }
    isFrameworkInitialized = false;
    frameworkInstance = null;
    throw error;
  }
}

/**
 * 启动框架
 */
export async function startFramework(): Promise<void> {
  const startTime = Date.now();

  try {
    // 显示简洁的启动横幅
    console.log('\n' + '═'.repeat(60));
    console.log('  🤖 Bot Framework v2.0');
    console.log('═'.repeat(60));

    // 初始化框架
    const framework = await initializeFramework();
    const initDuration = Date.now() - startTime;

    // 启动框架
    const launchStart = Date.now();
    await framework.start();
    const launchDuration = Date.now() - launchStart;

    const logger = framework.logger;
    const stats = framework.getStats();

    // 使用日志系统记录启动信息
    logger.info('框架启动成功', {
      adapters: {
        connected: stats.adapters.connected,
        total: stats.adapters.total
      },
      plugins: {
        active: stats.plugins.active,
        total: stats.plugins.total
      },
      performance: {
        initDuration,
        launchDuration
      }
    });

    // 简洁的控制台输出（只在启动时）
    console.log('✓ 框架启动成功\n');
    console.log(`  适配器: ${stats.adapters.connected}/${stats.adapters.total} 已连接`);
    console.log(`  插件:   ${stats.plugins.active}/${stats.plugins.total} 已激活`);
    console.log(`  耗时:   初始化 ${initDuration}ms | 启动 ${launchDuration}ms\n`);
    console.log('═'.repeat(60) + '\n');

    // 注册退出处理函数
    const gracefulShutdown = async (signal: string) => {
      if (isShuttingDown) {
        logger.warn('已在关闭过程中，忽略重复信号', { signal });
        return;
      }

      isShuttingDown = true;
      logger.info('收到关闭信号，开始优雅退出', { signal });
      
      try {
        await shutdownFramework();
        logger.info('框架关闭完成');
        process.exit(0);
      } catch (error) {
        logger.error('关闭框架时出错', error as Error);
        process.exit(1);
      }
    };

    process.on('SIGINT', () => gracefulShutdown('SIGINT'));
    process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));

    // 监听未捕获异常
    process.on('uncaughtException', (error) => {
      logger.fatal('未捕获的异常', error);
      setTimeout(() => gracefulShutdown('uncaughtException'), 100);
    });

    process.on('unhandledRejection', (reason, promise) => {
      logger.error('未处理的Promise拒绝', new Error(String(reason)));
    });

  } catch (error) {
    const errMsg = (error as Error).message;
    console.error('\n✖ 框架启动失败:', errMsg);
    if (frameworkInstance?.logger) {
      frameworkInstance.logger.fatal('框架启动失败', error as Error);
    }
    if (frameworkInstance) {
      try {
        await frameworkInstance.destroy();
      } catch (destroyError) {
        if (frameworkInstance?.logger) {
          frameworkInstance.logger.error('清理失败', destroyError as Error);
        } else {
          console.error('清理失败:', (destroyError as Error).message);
        }
      }
    }
    process.exit(1);
  }
}

/**
 * 关闭框架
 */
export async function shutdownFramework(): Promise<void> {
  if (!frameworkInstance) {
    console.log('框架实例不存在，无需关闭');
    return;
  }

  const shutdownStartTime = Date.now();
  const logger = frameworkInstance.logger;

  try {
    console.log('\n正在关闭框架...');
    logger.info('开始关闭框架');

    // 使用超时保护关闭过程
    const shutdownTimeout = 10000; // 10秒超时
    await Promise.race([
      (async () => {
        // 停止框架
        logger.debug('停止框架组件');
        await frameworkInstance.stop();

        // 销毁框架
        logger.debug('销毁框架资源');
        await frameworkInstance.destroy();
      })(),
      new Promise((_, reject) => 
        setTimeout(() => reject(new Error('框架关闭超时')), shutdownTimeout)
      )
    ]);

    const shutdownDuration = Date.now() - shutdownStartTime;
    logger.info('框架已关闭', { duration: shutdownDuration });
    console.log(`✓ 框架已关闭 (${shutdownDuration}ms)\n`);

    // 清理状态
    frameworkInstance = null;
    isFrameworkInitialized = false;

  } catch (error) {
    const errorMsg = (error as Error).message;
    logger.error('关闭失败', error as Error);
    console.error(`\n✖ 关闭失败: ${errorMsg}`);
    
    // 强制清理
    frameworkInstance = null;
    isFrameworkInitialized = false;
    
    // 如果是超时，强制退出
    if (errorMsg.includes('超时')) {
      console.error('关闭超时，强制退出');
      setTimeout(() => process.exit(1), 1000);
    }
    
    throw error;
  } finally {
    isShuttingDown = false;
  }
}

/**
 * 获取框架实例
 */
export function getFrameworkInstance(): FrameworkManager | null {
  return frameworkInstance;
}

/**
 * 获取配置管理器
 */
export function getConfigManager() {
  if (!frameworkInstance) {
    throw new Error('框架未初始化');
  }
  return frameworkInstance.config;
}

/**
 * 检查框架是否已初始化
 */
export function isInitialized(): boolean {
  return isFrameworkInitialized;
}

/**
 * 检查框架是否正在运行
 */
export function isRunning(): boolean {
  return frameworkInstance?.isRunning() || false;
}

/**
 * 获取框架统计信息
 */
export function getFrameworkStats() {
  if (!frameworkInstance) {
    throw new Error('框架未初始化');
  }
  return frameworkInstance.getStats();
}

/**
 * 重载插件
 */
export async function reloadPlugin(pluginId: string): Promise<void> {
  if (!frameworkInstance) {
    throw new Error('框架未初始化');
  }
  await frameworkInstance.reloadPlugin(pluginId);
}

/**
 * 获取适配器
 */
export function getAdapter(adapterId: string) {
  if (!frameworkInstance) {
    throw new Error('框架未初始化');
  }
  return frameworkInstance.getAdapter(adapterId);
}

/**
 * 获取插件
 */
export function getPlugin(pluginId: string) {
  if (!frameworkInstance) {
    throw new Error('框架未初始化');
  }
  return frameworkInstance.getPlugin(pluginId);
}

// 如果直接运行此文件，则启动框架
if (require.main === module) {
  startFramework().catch((error) => {
    console.error('启动框架时发生错误:', error);
    process.exit(1);
  });
}

export default {
  initializeFramework,
  startFramework,
  shutdownFramework,
  getFrameworkInstance,
  getConfigManager,
  isInitialized,
  isRunning,
  getFrameworkStats,
  reloadPlugin,
  getAdapter,
  getPlugin
};