'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Coins } from 'lucide-react';
import { ApiError, api, hasToken } from '@/lib/api';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

interface Row {
  scenario: string;
  tokens: number;
  cost: number;
}

export default function UsagePage() {
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>([]);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!hasToken()) { router.replace('/login'); return; }
    api<Row[]>('/usage/summary')
      .then(setRows)
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) router.replace('/login');
        else setErr(e.message);
      });
  }, [router]);

  const totalTokens = rows.reduce((s, r) => s + r.tokens, 0);
  const totalCost = rows.reduce((s, r) => s + r.cost, 0);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold tracking-tight">用量统计</h2>
        <p className="mt-1 text-sm text-muted-foreground">当前工作区的 Token 消耗与成本估算</p>
      </div>

      {err && <p className="text-sm text-destructive">{err}</p>}

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Token 总量</CardDescription>
            <CardTitle className="text-2xl">{totalTokens.toLocaleString()}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>估算总成本</CardDescription>
            <CardTitle className="text-2xl flex items-center gap-2">
              <Coins className="h-5 w-5 text-amber-500" />
              ${totalCost.toFixed(4)}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">按场景明细</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>场景</TableHead>
                <TableHead className="text-right">Token 总量</TableHead>
                <TableHead className="text-right">估算成本（USD）</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.scenario}>
                  <TableCell className="font-medium">{r.scenario}</TableCell>
                  <TableCell className="text-right">{r.tokens.toLocaleString()}</TableCell>
                  <TableCell className="text-right">${r.cost.toFixed(6)}</TableCell>
                </TableRow>
              ))}
              {rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={3} className="h-24 text-center text-muted-foreground">暂无数据</TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
