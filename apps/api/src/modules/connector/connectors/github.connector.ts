import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Connector, FetchedDoc } from '../connector.types';

interface GithubConfig {
  /** "owner/repo" */
  repo: string;
  /** 默认分支 */
  branch?: string;
  /** 仅同步以这些前缀开头的路径（数组），空 = 全仓 */
  paths?: string[];
  /** 私有仓必填，公开仓可选；用于提高 rate limit */
  token?: string;
}

const TEXT_EXTENSIONS = ['.md', '.markdown', '.mdx', '.rst', '.txt'];
const MAX_FILE_BYTES = 1_000_000; // 单文件 1MB 上限，避免巨型文件压垮 embedding

/**
 * 拉取 GitHub 仓库内的 Markdown / 文本类文件。
 * 用 REST API（contents + git/trees），不引入 octokit 减少依赖体积。
 */
@Injectable()
export class GithubConnector implements Connector {
  readonly type = 'github' as const;
  private readonly logger = new Logger(GithubConnector.name);

  async *fetch(config: GithubConfig): AsyncIterable<FetchedDoc> {
    if (!config?.repo || !/^[\w.-]+\/[\w.-]+$/.test(config.repo)) {
      throw new BadRequestException('GitHub 数据源 repo 必须形如 "owner/name"');
    }
    const headers = this.headers(config.token);
    const branch = config.branch?.trim() || (await this.defaultBranch(config.repo, headers));

    // 列出该 ref 下的全部文件树（recursive=1 一次拿全）
    const treeUrl = `https://api.github.com/repos/${config.repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`;
    const treeRes = await fetch(treeUrl, { headers });
    if (!treeRes.ok) {
      const body = await treeRes.text();
      if (treeRes.status === 403 && /rate limit/i.test(body)) {
        throw new BadRequestException(
          'GitHub API rate limit 已耗尽（未认证 60 次/小时）。请在数据源里填上 GitHub Personal Access Token，提高至 5000 次/小时。',
        );
      }
      throw new BadRequestException(`无法列出仓库（HTTP ${treeRes.status}）：${body.slice(0, 200)}`);
    }
    const tree = (await treeRes.json()) as { tree?: Array<{ path: string; type: string; size: number }> };
    const candidates = (tree.tree ?? []).filter((entry) => {
      if (entry.type !== 'blob') return false;
      const lower = entry.path.toLowerCase();
      if (!TEXT_EXTENSIONS.some((ext) => lower.endsWith(ext))) return false;
      if (entry.size > MAX_FILE_BYTES) return false;
      if (config.paths?.length) {
        return config.paths.some((p) => entry.path.startsWith(p.replace(/^\/+/, '')));
      }
      return true;
    });

    this.logger.log(`GitHub ${config.repo}@${branch}: ${candidates.length} 个候选文件`);

    for (const entry of candidates) {
      const rawUrl = `https://raw.githubusercontent.com/${config.repo}/${branch}/${entry.path}`;
      const fileRes = await fetch(rawUrl, { headers });
      if (!fileRes.ok) {
        this.logger.warn(`跳过 ${entry.path}: HTTP ${fileRes.status}`);
        continue;
      }
      const buffer = Buffer.from(await fileRes.arrayBuffer());
      const sourceUri = `github://${config.repo}@${branch}:${entry.path}`;
      yield {
        sourceUri,
        filename: entry.path,
        buffer,
        contentType: entry.path.toLowerCase().endsWith('.md') ? 'text/markdown' : 'text/plain',
      };
    }
  }

  private async defaultBranch(repo: string, headers: Record<string, string>): Promise<string> {
    const res = await fetch(`https://api.github.com/repos/${repo}`, { headers });
    if (!res.ok) {
      // 未配置 token 容易撞 rate limit；fallback 到 main（仍允许后续通过 raw.githubusercontent.com 拉文件）
      this.logger.warn(`无法获取 ${repo} 默认分支（HTTP ${res.status}），fallback 到 'main'。建议填 GitHub token 以避免 rate limit。`);
      return 'main';
    }
    const data = (await res.json()) as { default_branch?: string };
    return data.default_branch ?? 'main';
  }

  private headers(token?: string): Record<string, string> {
    const h: Record<string, string> = {
      'User-Agent': 'InfraBot/0.1',
      Accept: 'application/vnd.github+json',
    };
    if (token) h.Authorization = `Bearer ${token}`;
    return h;
  }
}
