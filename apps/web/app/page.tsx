import Link from 'next/link';
import { MessageSquare, BookOpen, Database, BarChart3, FlaskConical, FileText, CreditCard } from 'lucide-react';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

const features = [
  { href: '/chat', title: '对话', desc: 'SSE 流式聊天 + RAG + Agent', icon: MessageSquare },
  { href: '/knowledge', title: '知识库', desc: '文档上传、分片与向量检索', icon: BookOpen },
  { href: '/sources', title: '数据源', desc: 'URL / GitHub 同步接入', icon: Database },
  { href: '/rag-evals', title: 'RAG 评测', desc: '召回质量验证', icon: FlaskConical },
  { href: '/prompts', title: 'Prompt 模板', desc: '管理 System Prompt', icon: FileText },
  { href: '/usage', title: '用量统计', desc: 'Token 消耗与成本估算', icon: BarChart3 },
  { href: '/billing', title: '订阅计费', desc: '套餐、额度、订单与续费', icon: CreditCard },
];

export default function Home() {
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Infra</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          AI 应用基础架构 — JWT 鉴权 / LLM 抽象 / 流式对话 / RAG / Agent / 成本统计
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {features.map((f) => (
          <Link key={f.href} href={f.href}>
            <Card className="h-full transition-all hover:-translate-y-0.5 hover:shadow-md">
              <CardHeader>
                <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-md bg-primary/10 text-primary">
                  <f.icon className="h-5 w-5" />
                </div>
                <CardTitle className="text-base">{f.title}</CardTitle>
                <CardDescription>{f.desc}</CardDescription>
              </CardHeader>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
