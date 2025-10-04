/**
 * 通用工具函数模块
 * 提供框架中常用的工具函数
 */

import * as path from 'path';
import * as fs from 'fs/promises';
import * as crypto from 'crypto';

/**
 * 字符串工具
 */
export class StringUtils {
  /**
   * 转换为驼峰命名
   */
  static toCamelCase(str: string): string {
    return str.replace(/[-_](\w)/g, (_, c) => c.toUpperCase());
  }

  /**
   * 转换为蛇形命名
   */
  static toSnakeCase(str: string): string {
    return str.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
  }

  /**
   * 转换为短横线命名
   */
  static toKebabCase(str: string): string {
    return str.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
  }

  /**
   * 首字母大写
   */
  static capitalize(str: string): string {
    return str.charAt(0).toUpperCase() + str.slice(1);
  }

  /**
   * 截断字符串
   */
  static truncate(str: string, maxLength: number, suffix = '...'): string {
    if (str.length <= maxLength) return str;
    return str.slice(0, maxLength - suffix.length) + suffix;
  }

  /**
   * 生成随机字符串
   */
  static random(length: number = 8, charset = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'): string {
    let result = '';
    for (let i = 0; i < length; i++) {
      result += charset.charAt(Math.floor(Math.random() * charset.length));
    }
    return result;
  }

  /**
   * 格式化模板字符串
   */
  static format(template: string, data: Record<string, any>): string {
    return template.replace(/\{(\w+)\}/g, (match, key) => {
      return data[key] !== undefined ? String(data[key]) : match;
    });
  }
}

/**
 * 对象工具
 */
export class ObjectUtils {
  /**
   * 深度克隆对象
   */
  static deepClone<T>(obj: T): T {
    if (obj === null || typeof obj !== 'object') return obj;
    if (obj instanceof Date) return new Date(obj.getTime()) as any;
    if (obj instanceof Array) return obj.map(item => ObjectUtils.deepClone(item)) as any;
    if (obj instanceof Set) return new Set([...obj].map(item => ObjectUtils.deepClone(item))) as any;
    if (obj instanceof Map) {
      return new Map([...obj].map(([k, v]) => [ObjectUtils.deepClone(k), ObjectUtils.deepClone(v)])) as any;
    }
    
    const clonedObj = {} as T;
    for (const key in obj) {
      if (obj.hasOwnProperty(key)) {
        clonedObj[key] = ObjectUtils.deepClone(obj[key]);
      }
    }
    return clonedObj;
  }

  /**
   * 深度合并对象
   */
  static deepMerge<T extends Record<string, any>>(target: T, ...sources: Partial<T>[]): T {
    if (!sources.length) return target;
    const source = sources.shift();
    
    if (ObjectUtils.isObject(target) && ObjectUtils.isObject(source)) {
      for (const key in source) {
        if (ObjectUtils.isObject(source[key])) {
          if (!target[key]) Object.assign(target, { [key]: {} });
          ObjectUtils.deepMerge(target[key], source[key] as any);
        } else {
          Object.assign(target, { [key]: source[key] });
        }
      }
    }
    
    return ObjectUtils.deepMerge(target, ...sources);
  }

  /**
   * 判断是否为普通对象
   */
  static isObject(item: any): boolean {
    return item && typeof item === 'object' && !Array.isArray(item);
  }

  /**
   * 获取对象的嵌套属性
   */
  static get(obj: any, path: string, defaultValue?: any): any {
    const keys = path.split('.');
    let result = obj;
    
    for (const key of keys) {
      if (result === null || result === undefined) {
        return defaultValue;
      }
      result = result[key];
    }
    
    return result !== undefined ? result : defaultValue;
  }

  /**
   * 设置对象的嵌套属性
   */
  static set(obj: any, path: string, value: any): void {
    const keys = path.split('.');
    const lastKey = keys.pop()!;
    let target = obj;
    
    for (const key of keys) {
      if (!target[key] || typeof target[key] !== 'object') {
        target[key] = {};
      }
      target = target[key];
    }
    
    target[lastKey] = value;
  }

  /**
   * 删除对象中值为 undefined 的属性
   */
  static removeUndefined<T extends Record<string, any>>(obj: T): T {
    const result = {} as T;
    for (const key in obj) {
      if (obj[key] !== undefined) {
        result[key] = obj[key];
      }
    }
    return result;
  }

  /**
   * 挑选对象的指定属性
   */
  static pick<T extends Record<string, any>, K extends keyof T>(obj: T, keys: K[]): Pick<T, K> {
    const result = {} as Pick<T, K>;
    for (const key of keys) {
      if (key in obj) {
        result[key] = obj[key];
      }
    }
    return result;
  }

  /**
   * 排除对象的指定属性
   */
  static omit<T extends Record<string, any>, K extends keyof T>(obj: T, keys: K[]): Omit<T, K> {
    const result = { ...obj };
    for (const key of keys) {
      delete result[key];
    }
    return result;
  }
}

/**
 * 数组工具
 */
export class ArrayUtils {
  /**
   * 数组去重
   */
  static unique<T>(arr: T[]): T[] {
    return [...new Set(arr)];
  }

  /**
   * 数组分块
   */
  static chunk<T>(arr: T[], size: number): T[][] {
    const chunks: T[][] = [];
    for (let i = 0; i < arr.length; i += size) {
      chunks.push(arr.slice(i, i + size));
    }
    return chunks;
  }

  /**
   * 数组打乱
   */
  static shuffle<T>(arr: T[]): T[] {
    const result = [...arr];
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  /**
   * 数组分组
   */
  static groupBy<T>(arr: T[], key: keyof T | ((item: T) => string)): Record<string, T[]> {
    return arr.reduce((groups, item) => {
      const groupKey = typeof key === 'function' ? key(item) : String(item[key]);
      if (!groups[groupKey]) {
        groups[groupKey] = [];
      }
      groups[groupKey].push(item);
      return groups;
    }, {} as Record<string, T[]>);
  }

  /**
   * 数组求和
   */
  static sum(arr: number[]): number {
    return arr.reduce((sum, num) => sum + num, 0);
  }

  /**
   * 数组平均值
   */
  static average(arr: number[]): number {
    return arr.length > 0 ? ArrayUtils.sum(arr) / arr.length : 0;
  }

  /**
   * 数组交集
   */
  static intersection<T>(...arrays: T[][]): T[] {
    if (arrays.length === 0) return [];
    return arrays.reduce((acc, arr) => acc.filter(item => arr.includes(item)));
  }

  /**
   * 数组差集
   */
  static difference<T>(arr1: T[], arr2: T[]): T[] {
    return arr1.filter(item => !arr2.includes(item));
  }
}

/**
 * 文件系统工具
 */
export class FileUtils {
  /**
   * 确保目录存在
   */
  static async ensureDir(dirPath: string): Promise<void> {
    try {
      await fs.access(dirPath);
    } catch {
      await fs.mkdir(dirPath, { recursive: true });
    }
  }

  /**
   * 检查文件是否存在
   */
  static async exists(filePath: string): Promise<boolean> {
    try {
      await fs.access(filePath);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * 读取 JSON 文件
   */
  static async readJSON<T = any>(filePath: string): Promise<T> {
    const content = await fs.readFile(filePath, 'utf-8');
    return JSON.parse(content);
  }

  /**
   * 写入 JSON 文件
   */
  static async writeJSON(filePath: string, data: any, indent: number = 2): Promise<void> {
    const content = JSON.stringify(data, null, indent);
    await FileUtils.ensureDir(path.dirname(filePath));
    await fs.writeFile(filePath, content, 'utf-8');
  }

  /**
   * 递归读取目录中的所有文件
   */
  static async readDirRecursive(dirPath: string, filter?: (file: string) => boolean): Promise<string[]> {
    const files: string[] = [];
    
    async function traverse(currentPath: string) {
      const entries = await fs.readdir(currentPath, { withFileTypes: true });
      
      for (const entry of entries) {
        const fullPath = path.join(currentPath, entry.name);
        
        if (entry.isDirectory()) {
          await traverse(fullPath);
        } else if (!filter || filter(fullPath)) {
          files.push(fullPath);
        }
      }
    }
    
    await traverse(dirPath);
    return files;
  }

  /**
   * 复制文件
   */
  static async copyFile(src: string, dest: string): Promise<void> {
    await FileUtils.ensureDir(path.dirname(dest));
    await fs.copyFile(src, dest);
  }

  /**
   * 删除文件或目录
   */
  static async remove(targetPath: string): Promise<void> {
    const stats = await fs.stat(targetPath);
    if (stats.isDirectory()) {
      await fs.rm(targetPath, { recursive: true, force: true });
    } else {
      await fs.unlink(targetPath);
    }
  }

  /**
   * 获取文件大小（字节）
   */
  static async getSize(filePath: string): Promise<number> {
    const stats = await fs.stat(filePath);
    return stats.size;
  }

  /**
   * 格式化文件大小
   */
  static formatSize(bytes: number): string {
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let size = bytes;
    let unitIndex = 0;
    
    while (size >= 1024 && unitIndex < units.length - 1) {
      size /= 1024;
      unitIndex++;
    }
    
    return `${size.toFixed(2)} ${units[unitIndex]}`;
  }
}

/**
 * 加密工具
 */
export class CryptoUtils {
  /**
   * 生成 MD5 哈希
   */
  static md5(data: string | Buffer): string {
    return crypto.createHash('md5').update(data).digest('hex');
  }

  /**
   * 生成 SHA256 哈希
   */
  static sha256(data: string | Buffer): string {
    return crypto.createHash('sha256').update(data).digest('hex');
  }

  /**
   * 生成随机 UUID
   */
  static uuid(): string {
    return crypto.randomUUID();
  }

  /**
   * 生成随机字节
   */
  static randomBytes(size: number): Buffer {
    return crypto.randomBytes(size);
  }

  /**
   * Base64 编码
   */
  static base64Encode(data: string | Buffer): string {
    const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data);
    return buffer.toString('base64');
  }

  /**
   * Base64 解码
   */
  static base64Decode(data: string): Buffer {
    return Buffer.from(data, 'base64');
  }

  /**
   * AES 加密
   */
  static aesEncrypt(data: string, key: string): string {
    const keyHash = crypto.createHash('sha256').update(key).digest();
    const iv = crypto.randomBytes(16);
    const cipher = crypto.createCipheriv('aes-256-cbc', keyHash, iv);
    
    let encrypted = cipher.update(data, 'utf8', 'hex');
    encrypted += cipher.final('hex');
    
    return iv.toString('hex') + ':' + encrypted;
  }

  /**
   * AES 解密
   */
  static aesDecrypt(data: string, key: string): string {
    const keyHash = crypto.createHash('sha256').update(key).digest();
    const parts = data.split(':');
    const iv = Buffer.from(parts[0], 'hex');
    const encrypted = parts[1];
    
    const decipher = crypto.createDecipheriv('aes-256-cbc', keyHash, iv);
    let decrypted = decipher.update(encrypted, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    
    return decrypted;
  }
}

/**
 * 时间工具
 */
export class TimeUtils {
  /**
   * 延迟执行
   */
  static async sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * 格式化时间戳
   */
  static formatTimestamp(timestamp: number, format: string = 'YYYY-MM-DD HH:mm:ss'): string {
    const date = new Date(timestamp);
    
    const tokens: Record<string, string> = {
      YYYY: date.getFullYear().toString(),
      MM: String(date.getMonth() + 1).padStart(2, '0'),
      DD: String(date.getDate()).padStart(2, '0'),
      HH: String(date.getHours()).padStart(2, '0'),
      mm: String(date.getMinutes()).padStart(2, '0'),
      ss: String(date.getSeconds()).padStart(2, '0'),
      SSS: String(date.getMilliseconds()).padStart(3, '0')
    };
    
    return format.replace(/YYYY|MM|DD|HH|mm|ss|SSS/g, match => tokens[match]);
  }

  /**
   * 计算时间差
   */
  static timeDiff(start: number, end: number = Date.now()): {
    milliseconds: number;
    seconds: number;
    minutes: number;
    hours: number;
    days: number;
  } {
    const diff = end - start;
    return {
      milliseconds: diff,
      seconds: Math.floor(diff / 1000),
      minutes: Math.floor(diff / 60000),
      hours: Math.floor(diff / 3600000),
      days: Math.floor(diff / 86400000)
    };
  }

  /**
   * 格式化持续时间
   */
  static formatDuration(ms: number): string {
    if (ms < 1000) return `${ms}ms`;
    if (ms < 60000) return `${(ms / 1000).toFixed(2)}s`;
    if (ms < 3600000) return `${(ms / 60000).toFixed(2)}m`;
    if (ms < 86400000) return `${(ms / 3600000).toFixed(2)}h`;
    return `${(ms / 86400000).toFixed(2)}d`;
  }

  /**
   * 解析持续时间字符串
   */
  static parseDuration(duration: string): number {
    const match = duration.match(/^(\d+(?:\.\d+)?)(ms|s|m|h|d)$/);
    if (!match) throw new Error(`Invalid duration format: ${duration}`);
    
    const value = parseFloat(match[1]);
    const unit = match[2];
    
    const multipliers: Record<string, number> = {
      ms: 1,
      s: 1000,
      m: 60000,
      h: 3600000,
      d: 86400000
    };
    
    return value * multipliers[unit];
  }
}

/**
 * 验证工具
 */
export class ValidationUtils {
  /**
   * 验证邮箱
   */
  static isEmail(email: string): boolean {
    const re = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return re.test(email);
  }

  /**
   * 验证 URL
   */
  static isURL(url: string): boolean {
    try {
      new URL(url);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * 验证 IP 地址
   */
  static isIP(ip: string): boolean {
    const ipv4 = /^(\d{1,3}\.){3}\d{1,3}$/;
    const ipv6 = /^([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}$/;
    return ipv4.test(ip) || ipv6.test(ip);
  }

  /**
   * 验证端口号
   */
  static isPort(port: number): boolean {
    return Number.isInteger(port) && port >= 0 && port <= 65535;
  }

  /**
   * 验证版本号
   */
  static isVersion(version: string): boolean {
    const re = /^\d+\.\d+\.\d+(-[\w.]+)?$/;
    return re.test(version);
  }
}

/**
 * Promise 工具
 */
export class PromiseUtils {
  /**
   * 带超时的 Promise
   */
  static timeout<T>(promise: Promise<T>, ms: number, message = 'Operation timeout'): Promise<T> {
    return Promise.race([
      promise,
      new Promise<T>((_, reject) =>
        setTimeout(() => reject(new Error(message)), ms)
      )
    ]);
  }

  /**
   * 重试执行
   */
  static async retry<T>(
    fn: () => Promise<T>,
    options: {
      retries?: number;
      delay?: number;
      backoff?: number;
      onRetry?: (error: Error, attempt: number) => void;
    } = {}
  ): Promise<T> {
    const {
      retries = 3,
      delay = 1000,
      backoff = 2,
      onRetry
    } = options;

    let lastError: Error;

    for (let i = 0; i <= retries; i++) {
      try {
        return await fn();
      } catch (error) {
        lastError = error as Error;
        
        if (i < retries) {
          onRetry?.(lastError, i + 1);
          await TimeUtils.sleep(delay * Math.pow(backoff, i));
        }
      }
    }

    throw lastError!;
  }

  /**
   * 限制并发数
   */
  static async mapLimit<T, R>(
    items: T[],
    limit: number,
    fn: (item: T, index: number) => Promise<R>
  ): Promise<R[]> {
    const results: R[] = [];
    const executing: Promise<void>[] = [];

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const promise = fn(item, i).then(result => {
        results[i] = result;
      });

      executing.push(promise);

      if (executing.length >= limit) {
        await Promise.race(executing);
        executing.splice(executing.findIndex(p => p === promise), 1);
      }
    }

    await Promise.all(executing);
    return results;
  }
}

/**
 * 导出所有工具类
 */
export default {
  StringUtils,
  ObjectUtils,
  ArrayUtils,
  FileUtils,
  CryptoUtils,
  TimeUtils,
  ValidationUtils,
  PromiseUtils
};


