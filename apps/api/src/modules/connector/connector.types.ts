/** 单个外部文档（拉到的"原始资源"）。 */
export interface FetchedDoc {
  /** 源端唯一标识，用于去重；建议 URL 风格便于排查 */
  sourceUri: string;
  /** 展示用文件名 */
  filename: string;
  /** 原始字节流 */
  buffer: Buffer;
  /** MIME，用于决定走 PDF / Markdown / 纯文本提取 */
  contentType: string;
}

/** 数据源类型枚举 */
export type ConnectorType = 'url' | 'github';

/** 连接器接口：给定配置，迭代列出所有可同步的文档 */
export interface Connector {
  readonly type: ConnectorType;
  fetch(config: any): AsyncIterable<FetchedDoc>;
}
