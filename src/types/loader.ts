/**
 * 框架类型加载器
 * 提供类型定义的动态加载和管理
 */

import { EventEmitter } from 'events';
import * as path from 'path';
import { FileUtils } from '../util/common';

/**
 * 类型定义接口
 */
export interface TypeDefinition {
  id: string;
  name: string;
  category: 'adapter' | 'plugin' | 'message' | 'event' | 'config' | 'custom';
  version: string;
  schema: any;
  validators?: Record<string, (value: any) => boolean>;
  converters?: Record<string, (value: any) => any>;
  metadata?: Record<string, any>;
}

/**
 * 类型注册表
 */
export interface TypeRegistry {
  adapters: Map<string, TypeDefinition>;
  plugins: Map<string, TypeDefinition>;
  messages: Map<string, TypeDefinition>;
  events: Map<string, TypeDefinition>;
  configs: Map<string, TypeDefinition>;
  custom: Map<string, TypeDefinition>;
}

/**
 * 类型验证结果
 */
export interface ValidationResult {
  valid: boolean;
  errors: Array<{
    field: string;
    message: string;
    value?: any;
  }>;
}

/**
 * 类型加载器类
 */
export class TypeLoader extends EventEmitter {
  private registry: TypeRegistry;
  private typeDefinitions = new Map<string, TypeDefinition>();

  constructor() {
    super();
    this.registry = {
      adapters: new Map(),
      plugins: new Map(),
      messages: new Map(),
      events: new Map(),
      configs: new Map(),
      custom: new Map()
    };
  }

  /**
   * 注册类型定义
   */
  registerType(definition: TypeDefinition): void {
    const { id, category } = definition;

    // 检查是否已存在
    if (this.typeDefinitions.has(id)) {
      throw new Error(`Type definition ${id} is already registered`);
    }

    // 验证定义
    this.validateTypeDefinition(definition);

    // 注册到对应分类
    const categoryMap = this.getCategoryMap(category);
    categoryMap.set(id, definition);
    this.typeDefinitions.set(id, definition);

    this.emit('type:registered', { definition });
  }

  /**
   * 注销类型定义
   */
  unregisterType(typeId: string): boolean {
    const definition = this.typeDefinitions.get(typeId);
    if (!definition) {
      return false;
    }

    const categoryMap = this.getCategoryMap(definition.category);
    categoryMap.delete(typeId);
    this.typeDefinitions.delete(typeId);

    this.emit('type:unregistered', { typeId });
    return true;
  }

  /**
   * 获取类型定义
   */
  getType(typeId: string): TypeDefinition | null {
    return this.typeDefinitions.get(typeId) || null;
  }

  /**
   * 获取分类下的所有类型
   */
  getTypesByCategory(category: TypeDefinition['category']): TypeDefinition[] {
    const categoryMap = this.getCategoryMap(category);
    return Array.from(categoryMap.values());
  }

  /**
   * 列出所有类型
   */
  listTypes(): TypeDefinition[] {
    return Array.from(this.typeDefinitions.values());
  }

  /**
   * 验证数据是否符合类型定义
   */
  validate(typeId: string, data: any): ValidationResult {
    const definition = this.getType(typeId);
    if (!definition) {
      return {
        valid: false,
        errors: [{ field: '_type', message: `Type ${typeId} not found` }]
      };
    }

    const errors: ValidationResult['errors'] = [];

    // 使用 JSON Schema 验证
    if (definition.schema) {
      const schemaErrors = this.validateAgainstSchema(data, definition.schema);
      errors.push(...schemaErrors);
    }

    // 使用自定义验证器
    if (definition.validators) {
      for (const [field, validator] of Object.entries(definition.validators)) {
        const value = this.getNestedValue(data, field);
        if (!validator(value)) {
          errors.push({
            field,
            message: `Validation failed for field ${field}`,
            value
          });
        }
      }
    }

    return {
      valid: errors.length === 0,
      errors
    };
  }

  /**
   * 转换数据类型
   */
  convert(typeId: string, data: any, targetFormat: string = 'default'): any {
    const definition = this.getType(typeId);
    if (!definition) {
      throw new Error(`Type ${typeId} not found`);
    }

    if (!definition.converters || !definition.converters[targetFormat]) {
      return data;
    }

    return definition.converters[targetFormat](data);
  }

  /**
   * 批量注册类型
   */
  registerTypes(definitions: TypeDefinition[]): void {
    for (const definition of definitions) {
      try {
        this.registerType(definition);
      } catch (error) {
        this.emit('type:register-error', {
          definition,
          error
        });
      }
    }
  }

  /**
   * 从文件加载类型定义
   */
  async loadFromFile(filePath: string): Promise<TypeDefinition[]> {
    if (!await FileUtils.exists(filePath)) {
      throw new Error(`Type definition file not found: ${filePath}`);
    }

    const ext = path.extname(filePath);
    let definitions: TypeDefinition[];

    if (ext === '.json') {
      const data = await FileUtils.readJSON(filePath);
      definitions = Array.isArray(data) ? data : [data];
    } else if (ext === '.js' || ext === '.ts') {
      const module = require(filePath);
      definitions = module.default || module;
    } else {
      throw new Error(`Unsupported file type: ${ext}`);
    }

    this.registerTypes(definitions);
    return definitions;
  }

  /**
   * 导出类型定义到文件
   */
  async exportToFile(filePath: string, category?: TypeDefinition['category']): Promise<void> {
    const definitions = category
      ? this.getTypesByCategory(category)
      : this.listTypes();

    await FileUtils.writeJSON(filePath, definitions);
  }

  /**
   * 清空所有类型
   */
  clear(): void {
    this.typeDefinitions.clear();
    this.registry.adapters.clear();
    this.registry.plugins.clear();
    this.registry.messages.clear();
    this.registry.events.clear();
    this.registry.configs.clear();
    this.registry.custom.clear();

    this.emit('types:cleared');
  }

  /**
   * 获取统计信息
   */
  getStats() {
    return {
      total: this.typeDefinitions.size,
      byCategory: {
        adapters: this.registry.adapters.size,
        plugins: this.registry.plugins.size,
        messages: this.registry.messages.size,
        events: this.registry.events.size,
        configs: this.registry.configs.size,
        custom: this.registry.custom.size
      }
    };
  }

  // ==================== 私有方法 ====================

  /**
   * 获取分类对应的 Map
   */
  private getCategoryMap(category: TypeDefinition['category']): Map<string, TypeDefinition> {
    switch (category) {
      case 'adapter': return this.registry.adapters;
      case 'plugin': return this.registry.plugins;
      case 'message': return this.registry.messages;
      case 'event': return this.registry.events;
      case 'config': return this.registry.configs;
      case 'custom': return this.registry.custom;
      default:
        throw new Error(`Unknown category: ${category}`);
    }
  }

  /**
   * 验证类型定义
   */
  private validateTypeDefinition(definition: TypeDefinition): void {
    if (!definition.id) {
      throw new Error('Type definition must have an id');
    }
    if (!definition.name) {
      throw new Error('Type definition must have a name');
    }
    if (!definition.category) {
      throw new Error('Type definition must have a category');
    }
    if (!definition.version) {
      throw new Error('Type definition must have a version');
    }
  }

  /**
   * 根据 JSON Schema 验证
   */
  private validateAgainstSchema(data: any, schema: any): ValidationResult['errors'] {
    const errors: ValidationResult['errors'] = [];

    // 简单的 JSON Schema 验证实现
    if (schema.type && typeof data !== schema.type) {
      errors.push({
        field: '_root',
        message: `Expected type ${schema.type}, got ${typeof data}`
      });
    }

    if (schema.required && Array.isArray(schema.required)) {
      for (const field of schema.required) {
        if (!(field in data)) {
          errors.push({
            field,
            message: `Required field ${field} is missing`
          });
        }
      }
    }

    if (schema.properties) {
      for (const [field, fieldSchema] of Object.entries(schema.properties)) {
        if (field in data) {
          const fieldErrors = this.validateAgainstSchema(data[field], fieldSchema as any);
          errors.push(...fieldErrors.map(err => ({
            ...err,
            field: `${field}.${err.field}`
          })));
        }
      }
    }

    return errors;
  }

  /**
   * 获取嵌套值
   */
  private getNestedValue(obj: any, path: string): any {
    const keys = path.split('.');
    let value = obj;

    for (const key of keys) {
      if (value === null || value === undefined) {
        return undefined;
      }
      value = value[key];
    }

    return value;
  }
}

/**
 * 类型构建器
 */
export class TypeBuilder {
  private definition: Partial<TypeDefinition> = {};

  setId(id: string): this {
    this.definition.id = id;
    return this;
  }

  setName(name: string): this {
    this.definition.name = name;
    return this;
  }

  setCategory(category: TypeDefinition['category']): this {
    this.definition.category = category;
    return this;
  }

  setVersion(version: string): this {
    this.definition.version = version;
    return this;
  }

  setSchema(schema: any): this {
    this.definition.schema = schema;
    return this;
  }

  addValidator(field: string, validator: (value: any) => boolean): this {
    if (!this.definition.validators) {
      this.definition.validators = {};
    }
    this.definition.validators[field] = validator;
    return this;
  }

  addConverter(format: string, converter: (value: any) => any): this {
    if (!this.definition.converters) {
      this.definition.converters = {};
    }
    this.definition.converters[format] = converter;
    return this;
  }

  setMetadata(metadata: Record<string, any>): this {
    this.definition.metadata = metadata;
    return this;
  }

  build(): TypeDefinition {
    if (!this.definition.id || !this.definition.name || 
        !this.definition.category || !this.definition.version) {
      throw new Error('Missing required fields for type definition');
    }

    return this.definition as TypeDefinition;
  }
}

/**
 * 全局类型加载器实例
 */
let globalTypeLoader: TypeLoader | null = null;

/**
 * 获取全局类型加载器
 */
export function getGlobalTypeLoader(): TypeLoader {
  if (!globalTypeLoader) {
    globalTypeLoader = new TypeLoader();
  }
  return globalTypeLoader;
}

/**
 * 设置全局类型加载器
 */
export function setGlobalTypeLoader(loader: TypeLoader): void {
  globalTypeLoader = loader;
}

/**
 * 创建类型加载器
 */
export function createTypeLoader(): TypeLoader {
  return new TypeLoader();
}

/**
 * 默认导出
 */
export default {
  TypeLoader,
  TypeBuilder,
  getGlobalTypeLoader,
  setGlobalTypeLoader,
  createTypeLoader
};
