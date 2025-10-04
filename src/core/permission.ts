/**
 * 权限管理系统
 * 实现基于角色的权限控制（RBAC）
 */

import { EventEmitter } from 'events';
import {
  Permission,
  Role,
  User,
  PermissionManager,
  UserId,
  Logger,
  DatabaseManager
} from './type';

/**
 * 权限管理器实现
 */
export class PermissionManagerImpl extends EventEmitter implements PermissionManager {
  private logger: Logger;
  private database: DatabaseManager;
  private users = new Map<UserId, User>();
  private roles = new Map<string, Role>();
  private permissions = new Map<string, Permission>();

  constructor(logger: Logger, database: DatabaseManager) {
    super();
    this.logger = logger.child('permission-manager');
    this.database = database;
    this.initializeDefaultRoles();
  }

  /**
   * 初始化默认角色
   */
  private async initializeDefaultRoles(): Promise<void> {
    // 管理员角色
    const adminRole: Role = {
      id: 'admin',
      name: '管理员',
      description: '系统管理员，拥有所有权限',
      permissions: [
        {
          id: 'admin.*',
          name: '管理员权限',
          description: '所有管理权限',
          resource: '*',
          action: '*'
        }
      ]
    };

    // 用户角色
    const userRole: Role = {
      id: 'user',
      name: '普通用户',
      description: '普通用户，基本权限',
      permissions: [
        {
          id: 'user.message.send',
          name: '发送消息',
          description: '发送消息权限',
          resource: 'message',
          action: 'send'
        },
        {
          id: 'user.data.read',
          name: '读取公开数据',
          description: '读取公开数据权限',
          resource: 'data.public',
          action: 'read'
        }
      ]
    };

    // 插件角色
    const pluginRole: Role = {
      id: 'plugin',
      name: '插件',
      description: '插件默认权限',
      permissions: [
        {
          id: 'plugin.data.private',
          name: '私有数据访问',
          description: '访问自己的私有数据',
          resource: 'data.private.self',
          action: '*'
        },
        {
          id: 'plugin.data.public.read',
          name: '公开数据读取',
          description: '读取公开数据',
          resource: 'data.public',
          action: 'read'
        },
        {
          id: 'plugin.event.emit',
          name: '事件发送',
          description: '发送事件权限',
          resource: 'event',
          action: 'emit'
        }
      ]
    };

    // 适配器角色
    const adapterRole: Role = {
      id: 'adapter',
      name: '适配器',
      description: '适配器默认权限',
      permissions: [
        {
          id: 'adapter.message.*',
          name: '消息处理',
          description: '消息收发权限',
          resource: 'message',
          action: '*'
        },
        {
          id: 'adapter.data.private',
          name: '私有数据访问',
          description: '访问自己的私有数据',
          resource: 'data.private.self',
          action: '*'
        },
        {
          id: 'adapter.event.*',
          name: '事件处理',
          description: '事件收发权限',
          resource: 'event',
          action: '*'
        }
      ]
    };

    // 注册默认角色
    await this.createRole(adminRole);
    await this.createRole(userRole);
    await this.createRole(pluginRole);
    await this.createRole(adapterRole);

    this.logger.info('默认角色初始化完成');
  }

  /**
   * 检查权限
   */
  async hasPermission(userId: UserId, resource: string, action: string): Promise<boolean> {
    try {
      const user = await this.getUser(userId);
      if (!user) {
        this.logger.debug('用户不存在', { userId });
        return false;
      }

      // 检查用户直接权限
      if (user.permissions) {
        for (const permission of user.permissions) {
          if (this.matchesPermission(permission, resource, action)) {
            this.logger.debug('用户直接权限匹配', { userId, resource, action, permission: permission.id });
            return true;
          }
        }
      }

      // 检查角色权限
      for (const roleId of user.roles) {
        const role = this.roles.get(roleId);
        if (role) {
          for (const permission of role.permissions) {
            if (this.matchesPermission(permission, resource, action)) {
              this.logger.debug('角色权限匹配', { userId, resource, action, role: roleId, permission: permission.id });
              return true;
            }
          }

          // 检查继承的角色
          if (role.inherits) {
            for (const inheritedRoleId of role.inherits) {
              if (await this.checkRolePermission(inheritedRoleId, resource, action)) {
                this.logger.debug('继承角色权限匹配', { userId, resource, action, inheritedRole: inheritedRoleId });
                return true;
              }
            }
          }
        }
      }

      this.logger.debug('权限检查失败', { userId, resource, action });
      return false;

    } catch (error) {
      this.logger.error('权限检查失败', error as Error, { userId, resource, action });
      return false;
    }
  }

  /**
   * 检查角色权限
   */
  private async checkRolePermission(roleId: string, resource: string, action: string): Promise<boolean> {
    const role = this.roles.get(roleId);
    if (!role) return false;

    for (const permission of role.permissions) {
      if (this.matchesPermission(permission, resource, action)) {
        return true;
      }
    }

    // 检查继承的角色
    if (role.inherits) {
      for (const inheritedRoleId of role.inherits) {
        if (await this.checkRolePermission(inheritedRoleId, resource, action)) {
          return true;
        }
      }
    }

    return false;
  }

  /**
   * 匹配权限
   */
  private matchesPermission(permission: Permission, resource: string, action: string): boolean {
    // 通配符匹配
    if (permission.resource === '*' && permission.action === '*') {
      return true;
    }

    if (permission.resource === '*' && permission.action === action) {
      return true;
    }

    if (permission.resource === resource && permission.action === '*') {
      return true;
    }

    if (permission.resource === resource && permission.action === action) {
      return true;
    }

    // 模式匹配
    if (this.matchesPattern(permission.resource, resource) && this.matchesPattern(permission.action, action)) {
      return true;
    }

    return false;
  }

  /**
   * 模式匹配（支持通配符）
   */
  private matchesPattern(pattern: string, value: string): boolean {
    if (pattern === '*') return true;
    if (pattern === value) return true;

    // 简单的通配符匹配
    const regex = new RegExp('^' + pattern.replace(/\*/g, '.*').replace(/\?/g, '.') + '$');
    return regex.test(value);
  }

  /**
   * 授予权限
   */
  async grantPermission(userId: UserId, permission: Permission): Promise<void> {
    try {
      const user = await this.getUser(userId);
      if (!user) {
        throw new Error(`用户不存在: ${userId}`);
      }

      if (!user.permissions) {
        user.permissions = [];
      }

      // 检查是否已有该权限
      const existingIndex = user.permissions.findIndex(p => p.id === permission.id);
      if (existingIndex >= 0) {
        user.permissions[existingIndex] = permission;
      } else {
        user.permissions.push(permission);
      }

      // 保存到数据库
      await this.saveUser(user);

      this.logger.info('权限授予成功', { userId, permission: permission.id });
      this.emit('permission:granted', { userId, permission });

    } catch (error) {
      this.logger.error('权限授予失败', error as Error, { userId, permission: permission.id });
      throw error;
    }
  }

  /**
   * 撤销权限
   */
  async revokePermission(userId: UserId, permissionId: string): Promise<void> {
    try {
      const user = await this.getUser(userId);
      if (!user) {
        throw new Error(`用户不存在: ${userId}`);
      }

      if (user.permissions) {
        user.permissions = user.permissions.filter(p => p.id !== permissionId);
        await this.saveUser(user);
      }

      this.logger.info('权限撤销成功', { userId, permissionId });
      this.emit('permission:revoked', { userId, permissionId });

    } catch (error) {
      this.logger.error('权限撤销失败', error as Error, { userId, permissionId });
      throw error;
    }
  }

  /**
   * 分配角色
   */
  async assignRole(userId: UserId, roleId: string): Promise<void> {
    try {
      const user = await this.getUser(userId);
      if (!user) {
        throw new Error(`用户不存在: ${userId}`);
      }

      const role = this.roles.get(roleId);
      if (!role) {
        throw new Error(`角色不存在: ${roleId}`);
      }

      if (!user.roles.includes(roleId)) {
        user.roles.push(roleId);
        await this.saveUser(user);
      }

      this.logger.info('角色分配成功', { userId, roleId });
      this.emit('role:assigned', { userId, roleId });

    } catch (error) {
      this.logger.error('角色分配失败', error as Error, { userId, roleId });
      throw error;
    }
  }

  /**
   * 移除角色
   */
  async removeRole(userId: UserId, roleId: string): Promise<void> {
    try {
      const user = await this.getUser(userId);
      if (!user) {
        throw new Error(`用户不存在: ${userId}`);
      }

      user.roles = user.roles.filter(r => r !== roleId);
      await this.saveUser(user);

      this.logger.info('角色移除成功', { userId, roleId });
      this.emit('role:removed', { userId, roleId });

    } catch (error) {
      this.logger.error('角色移除失败', error as Error, { userId, roleId });
      throw error;
    }
  }

  /**
   * 获取用户
   */
  async getUser(userId: UserId): Promise<User | null> {
    try {
      // 先从缓存获取
      let user = this.users.get(userId);
      if (user) {
        return user;
      }

      // 从数据库获取
      const userData = await this.database.sqlite.query(
        'SELECT * FROM users WHERE id = ?',
        [userId]
      );

      if (userData.length > 0) {
        user = {
          id: userData[0].id,
          username: userData[0].username,
          roles: JSON.parse(userData[0].roles || '[]'),
          permissions: JSON.parse(userData[0].permissions || '[]'),
          metadata: JSON.parse(userData[0].metadata || '{}')
        };

        // 缓存用户
        this.users.set(userId, user);
        return user;
      }

      return null;

    } catch (error) {
      this.logger.error('获取用户失败', error as Error, { userId });
      return null;
    }
  }

  /**
   * 创建用户
   */
  async createUser(user: User): Promise<void> {
    try {
      // 确保用户表存在
      await this.ensureUserTable();

      await this.database.sqlite.run(
        'INSERT OR REPLACE INTO users (id, username, roles, permissions, metadata) VALUES (?, ?, ?, ?, ?)',
        [
          user.id,
          user.username,
          JSON.stringify(user.roles),
          JSON.stringify(user.permissions || []),
          JSON.stringify(user.metadata || {})
        ]
      );

      // 缓存用户
      this.users.set(user.id, user);

      this.logger.info('用户创建成功', { userId: user.id, username: user.username });
      this.emit('user:created', user);

    } catch (error) {
      this.logger.error('用户创建失败', error as Error, { userId: user.id });
      throw error;
    }
  }

  /**
   * 保存用户
   */
  private async saveUser(user: User): Promise<void> {
    await this.database.sqlite.run(
      'UPDATE users SET username = ?, roles = ?, permissions = ?, metadata = ? WHERE id = ?',
      [
        user.username,
        JSON.stringify(user.roles),
        JSON.stringify(user.permissions || []),
        JSON.stringify(user.metadata || {}),
        user.id
      ]
    );

    // 更新缓存
    this.users.set(user.id, user);
  }

  /**
   * 创建角色
   */
  async createRole(role: Role): Promise<void> {
    try {
      this.roles.set(role.id, role);

      // 保存到数据库
      await this.ensureRoleTable();
      await this.database.sqlite.run(
        'INSERT OR REPLACE INTO roles (id, name, description, permissions, inherits) VALUES (?, ?, ?, ?, ?)',
        [
          role.id,
          role.name,
          role.description || '',
          JSON.stringify(role.permissions),
          JSON.stringify(role.inherits || [])
        ]
      );

      this.logger.info('角色创建成功', { roleId: role.id, name: role.name });
      this.emit('role:created', role);

    } catch (error) {
      this.logger.error('角色创建失败', error as Error, { roleId: role.id });
      throw error;
    }
  }

  /**
   * 删除角色
   */
  async deleteRole(roleId: string): Promise<void> {
    try {
      this.roles.delete(roleId);

      await this.database.sqlite.run('DELETE FROM roles WHERE id = ?', [roleId]);

      this.logger.info('角色删除成功', { roleId });
      this.emit('role:deleted', { roleId });

    } catch (error) {
      this.logger.error('角色删除失败', error as Error, { roleId });
      throw error;
    }
  }

  /**
   * 确保用户表存在
   */
  private async ensureUserTable(): Promise<void> {
    await this.database.sqlite.run(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL,
        roles TEXT DEFAULT '[]',
        permissions TEXT DEFAULT '[]',
        metadata TEXT DEFAULT '{}',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
  }

  /**
   * 确保角色表存在
   */
  private async ensureRoleTable(): Promise<void> {
    await this.database.sqlite.run(`
      CREATE TABLE IF NOT EXISTS roles (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT,
        permissions TEXT DEFAULT '[]',
        inherits TEXT DEFAULT '[]',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
  }

  /**
   * 获取所有角色
   */
  getRoles(): Map<string, Role> {
    return new Map(this.roles);
  }

  /**
   * 获取角色
   */
  getRole(roleId: string): Role | null {
    return this.roles.get(roleId) || null;
  }

  /**
   * 检查用户是否有角色
   */
  async hasRole(userId: UserId, roleId: string): Promise<boolean> {
    const user = await this.getUser(userId);
    return user ? user.roles.includes(roleId) : false;
  }

  /**
   * 获取用户权限列表
   */
  async getUserPermissions(userId: UserId): Promise<Permission[]> {
    const user = await this.getUser(userId);
    if (!user) return [];

    const permissions: Permission[] = [];

    // 添加用户直接权限
    if (user.permissions) {
      permissions.push(...user.permissions);
    }

    // 添加角色权限
    for (const roleId of user.roles) {
      const role = this.roles.get(roleId);
      if (role) {
        permissions.push(...role.permissions);

        // 添加继承的角色权限
        if (role.inherits) {
          for (const inheritedRoleId of role.inherits) {
            const inheritedRole = this.roles.get(inheritedRoleId);
            if (inheritedRole) {
              permissions.push(...inheritedRole.permissions);
            }
          }
        }
      }
    }

    // 去重
    const uniquePermissions = permissions.filter((permission, index, self) =>
      index === self.findIndex(p => p.id === permission.id)
    );

    return uniquePermissions;
  }
}

export default PermissionManagerImpl;