import { BRAND } from "@/lib/brand";
import { ArrowRight, Check, Info, MoreHorizontal, Search, Sparkles, X } from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";

const colors = [
  ["Primary", "#2754AE", "Основной брендовый цвет"],
  ["Secondary", "#E8F0FF", "Фон выделенных элементов"],
  ["Background", "#FFFFFF", "Основной фон приложения"],
  ["Card", "#FFFFFF", "Поверхности и карточки"],
  ["Muted", "#F1F5FA", "Вторичный фон и состояния"],
  ["Foreground", "#1A1A18", "Основной текст"],
  ["Muted text", "#58708F", "Подписи и вспомогательный текст"],
  ["Border", "#DCE7F5", "Границы компонентов"],
  ["Destructive", "#A32D2D", "Ошибки и опасные действия"],
];

function Section({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return <section className="space-y-4"><div><h2 className="text-lg font-semibold">{title}</h2><p className="text-sm text-muted-foreground">{description}</p></div>{children}</section>;
}

export default function BrandBookPage() {
  return (
    <main className="min-h-svh bg-[#F8F8F7] px-4 py-8 text-[#1A1A18] sm:px-8 lg:px-14">
      <div className="mx-auto max-w-7xl space-y-12">
        <header className="flex flex-wrap items-start justify-between gap-6">
          <div className="space-y-4"><BrandLogo /><div><p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-[#2754AE]">Brand book / UI inventory</p><h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{BRAND} visual system</h1><p className="mt-2 max-w-2xl text-sm text-[#58708F]">Живая витрина компонентов проекта: цвета, типографика, размеры, состояния и скругления.</p></div></div>
          <div className="rounded-xl border border-[#E8E7E2] bg-white px-4 py-3 text-xs text-[#6B6B67]"><span className="font-semibold text-[#1A1A18]">Light only</span><br />Тёмная тема отключена</div>
        </header>

        <Section title="1. Цветовая палитра" description="Токены из globals.css — источник правды для интерфейса.">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">{colors.map(([name, value, note]) => <div key={name} className="overflow-hidden rounded-xl border border-[#E8E7E2] bg-white"><div className="h-20" style={{ backgroundColor: value }} /><div className="space-y-1 p-3"><p className="text-sm font-medium">{name}</p><code className="text-xs text-[#534AB7]">{value}</code><p className="text-[11px] text-[#6B6B67]">{note}</p></div></div>)}</div>
        </Section>

        <Section title="2. Типографика" description="Geist для интерфейса, Geist Mono для технических значений.">
          <Card><CardContent className="space-y-5 pt-4"><div><p className="text-xs text-muted-foreground">Display / 36 px / 600</p><p className="text-4xl font-semibold tracking-tight">Продажи растут с {BRAND}</p></div><Separator /><div><p className="text-xs text-muted-foreground">Heading / 24 px / 500</p><p className="text-2xl font-medium">Воронка продаж</p></div><div><p className="text-xs text-muted-foreground">Body / 14 px / 400</p><p className="max-w-2xl text-sm">Управляйте контактами, сделками и задачами в одном рабочем пространстве.</p></div><div><p className="text-xs text-muted-foreground">Mono / 12 px</p><code className="font-mono text-xs text-primary">tenant_id · crm.glasscenter.kg · 2026</code></div></CardContent></Card>
        </Section>

        <Section title="3. Кнопки и состояния" description="Высоты, варианты, иконки, hover/focus/disabled состояния.">
          <Card><CardContent className="flex flex-wrap items-center gap-3 pt-4"><Button>Основная <ArrowRight /></Button><Button variant="secondary">Вторичная</Button><Button variant="outline">Контурная</Button><Button variant="ghost">Ghost</Button><Button variant="destructive">Удалить <X /></Button><Button variant="link">Ссылка</Button><Button size="sm">Small</Button><Button size="lg">Large</Button><Button size="icon" aria-label="Настройки"><MoreHorizontal /></Button><Button disabled>Disabled</Button></CardContent></Card>
        </Section>

        <Section title="4. Формы и контролы" description="Стандартные размеры инпутов, лейблы, подсказки, select, textarea и checkbox.">
          <Card><CardContent className="grid gap-5 pt-4 md:grid-cols-2"><div className="space-y-2"><Label htmlFor="brand-name">Название компании</Label><Input id="brand-name" placeholder="Например, Glass Center" /><p className="text-xs text-muted-foreground">Подсказка под полем</p></div><div className="space-y-2"><Label>Статус сделки</Label><Select defaultValue="active"><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="active">Активная</SelectItem><SelectItem value="won">Успешная</SelectItem><SelectItem value="lost">Закрыта</SelectItem></SelectContent></Select></div><div className="space-y-2"><Label htmlFor="brand-note">Заметка</Label><Textarea id="brand-note" placeholder="Добавьте комментарий…" /></div><div className="space-y-4"><div className="relative"><Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" /><Input className="pl-9" placeholder="Поиск по CRM" /></div><label className="flex items-center gap-2 text-sm"><Checkbox defaultChecked /> Уведомлять команду об изменениях</label><label className="flex items-center gap-2 text-sm text-muted-foreground"><Checkbox disabled /> Недоступная опция</label></div></CardContent></Card>
        </Section>

        <Section title="5. Карточки, бейджи и аватары" description="Поверхности для метрик, статусов, профилей и контекстных действий.">
          <div className="grid gap-4 md:grid-cols-3"><Card><CardHeader><CardTitle>Новые сделки</CardTitle><CardDescription>За последние 30 дней</CardDescription></CardHeader><CardContent><p className="text-3xl font-semibold">128</p><p className="mt-1 text-xs text-emerald-600">+12,4% к прошлому месяцу</p></CardContent></Card><Card><CardHeader className="flex-row items-center justify-between"><CardTitle>Статусы</CardTitle><Info className="size-4 text-muted-foreground" /></CardHeader><CardContent className="flex flex-wrap gap-2"><Badge>В работе</Badge><Badge variant="secondary">На проверке</Badge><Badge variant="outline">Черновик</Badge><Badge variant="destructive">Ошибка</Badge></CardContent></Card><Card><CardHeader><CardTitle>Команда</CardTitle></CardHeader><CardContent className="flex items-center gap-3"><Avatar size="lg"><AvatarFallback className="bg-[#D4E8F5] text-[#1A5C7A]">NM</AvatarFallback></Avatar><div><p className="text-sm font-medium">Нгуен Минь</p><p className="text-xs text-muted-foreground">Manager</p></div></CardContent></Card></div>
        </Section>

        <Section title="6. Навигация и обратная связь" description="Табы, уведомления, skeleton и основные интерактивные состояния.">
          <Card><CardContent className="space-y-6 pt-4"><Tabs defaultValue="overview"><TabsList><TabsTrigger value="overview">Обзор</TabsTrigger><TabsTrigger value="activity">Активность</TabsTrigger><TabsTrigger value="files">Файлы</TabsTrigger></TabsList><TabsContent value="overview" className="rounded-lg border border-[#E8E7E2] p-4 text-sm">Активный таб использует primary-акцент и фон поверхности.</TabsContent></Tabs><div className="flex flex-wrap items-center gap-3"><span className="inline-flex items-center gap-2 rounded-lg border border-[#E8E7E2] bg-white px-3 py-2 text-sm"><Check className="size-4 text-emerald-600" /> Сохранено</span><span className="inline-flex items-center gap-2 rounded-lg border border-[#E8E7E2] bg-white px-3 py-2 text-sm"><Sparkles className="size-4 text-[#534AB7]" /> AI готов</span><Skeleton className="h-8 w-36" /></div></CardContent></Card>
        </Section>

        <footer className="border-t border-[#DCE7F5] pt-5 text-xs text-[#58708F]">Размеры: базовый font-size 16 px · input 40 px · button 40 px · select 40 px · radius 10 px · card radius 12 px · focus ring 3 px.</footer>
      </div>
    </main>
  );
}
