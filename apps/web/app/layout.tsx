import './globals.css';
import type { Metadata } from 'next';
import { Shell } from './shell';

export const metadata: Metadata = { title: 'Infra', description: 'AI 应用基础架构' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
