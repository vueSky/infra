import { BadRequestException, Injectable } from '@nestjs/common';
import { Connector, FetchedDoc } from '../connector.types';

interface UrlConfig {
  url: string;
  sitemapUrl?: string;
  maxPages?: number;
}

/**
 * 单 URL 抓取：HTML 抽主体文本 / PDF 走 pdf-parse / 其他 utf8 直读。
 * 单文档源，每次同步 yield 一条。
 */
@Injectable()
export class UrlConnector implements Connector {
  readonly type = 'url' as const;

  async *fetch(config: UrlConfig): AsyncIterable<FetchedDoc> {
    if (!config?.url) throw new BadRequestException('URL 数据源缺少 url 字段');
    const url = config.url.trim();
    if (!/^https?:\/\//i.test(url)) {
      throw new BadRequestException('仅支持 http/https URL');
    }

    if (config.sitemapUrl?.trim()) {
      const maxPages = Math.max(1, Math.min(Number(config.maxPages ?? 50), 200));
      const urls = await fetchSitemapUrls(config.sitemapUrl.trim(), maxPages);
      for (const pageUrl of urls) {
        yield await fetchUrl(pageUrl);
      }
      return;
    }

    yield await fetchUrl(url);
  }
}

async function fetchUrl(url: string): Promise<FetchedDoc> {
    const res = await fetch(url, {
      redirect: 'follow',
      headers: { 'User-Agent': 'InfraBot/0.1 (+https://github.com/)' },
    });
    if (!res.ok) {
      throw new BadRequestException(`抓取失败 HTTP ${res.status}`);
    }
    const ct = (res.headers.get('content-type') || 'text/plain').toLowerCase();
    const arrayBuf = await res.arrayBuffer();
    const buffer = Buffer.from(arrayBuf);
    const filename = deriveFilename(url, ct);

    return {
      sourceUri: url,
      filename,
      buffer: ct.includes('text/html') ? Buffer.from(stripHtml(buffer.toString('utf8')), 'utf8') : buffer,
      contentType: ct.includes('text/html') ? 'text/plain' : ct,
    };
}

async function fetchSitemapUrls(sitemapUrl: string, limit: number): Promise<string[]> {
  if (!/^https?:\/\//i.test(sitemapUrl)) {
    throw new BadRequestException('sitemapUrl 仅支持 http/https URL');
  }
  const res = await fetch(sitemapUrl, {
    redirect: 'follow',
    headers: { 'User-Agent': 'InfraBot/0.1 (+https://github.com/)' },
  });
  if (!res.ok) throw new BadRequestException(`Sitemap 抓取失败 HTTP ${res.status}`);
  const xml = await res.text();
  const urls = Array.from(xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi))
    .map((match) => decodeXml(match[1]).trim())
    .filter((item) => /^https?:\/\//i.test(item))
    .filter((item) => !/\.(xml|gz)$/i.test(new URL(item).pathname))
    .slice(0, limit);
  if (urls.length === 0) throw new BadRequestException('Sitemap 中没有可同步页面 URL');
  return urls;
}

/** 派生文件名：从 path 取 basename，没有就用域名 */
function deriveFilename(url: string, contentType: string): string {
  try {
    const u = new URL(url);
    const last = u.pathname.split('/').filter(Boolean).pop();
    if (last && last.includes('.')) return last;
    const ext = contentType.includes('pdf') ? '.pdf' : '.txt';
    return `${u.hostname}${ext}`;
  } catch {
    return 'page.txt';
  }
}

/**
 * 朴素 HTML → 文本：去掉 script/style，剥标签，合并空白。
 * 不引入 cheerio/readability 等重依赖；MVP 阶段够用。
 */
function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/(p|div|li|h[1-6]|tr|br)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function decodeXml(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}
