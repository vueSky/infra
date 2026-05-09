import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { UsersService } from '../users/users.service';
import { WorkspaceService } from '../workspace/workspace.service';

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersService,
    private readonly jwt: JwtService,
    private readonly workspaces: WorkspaceService,
  ) {}

  async register(email: string, password: string) {
    const normalizedEmail = email.trim().toLowerCase();
    const existing = await this.users.findByEmail(normalizedEmail);
    if (existing) throw new ConflictException('邮箱已注册');

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await this.users.create(normalizedEmail, passwordHash);
    // 注册即创建个人工作区，确保用户有可用的 workspace 上下文
    await this.workspaces.create(user.id, '我的工作区');
    return this.issueToken(user.id, user.email);
  }

  async login(email: string, password: string) {
    const user = await this.users.findByEmail(email.trim().toLowerCase());
    if (!user) throw new UnauthorizedException('邮箱或密码错误');

    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) throw new UnauthorizedException('邮箱或密码错误');

    return this.issueToken(user.id, user.email);
  }

  private issueToken(userId: string, email: string) {
    return {
      accessToken: this.jwt.sign({ sub: userId, email }),
    };
  }
}
