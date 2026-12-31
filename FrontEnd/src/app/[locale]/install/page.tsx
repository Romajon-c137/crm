import { headers } from "next/headers";
import { redirect } from "@/i18n/navigation";
import { getLocale } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { Download } from "lucide-react";
export default async function Install() {
  const locale = await getLocale();
  if (!/Android/i.test((await headers()).get("user-agent") || ""))
    redirect({ href: "/login", locale });
  return (
    <main className="grid min-h-dvh place-items-center bg-muted/40 p-6">
      <section className="max-w-sm text-center space-y-5">
        <h1 className="font-semibold text-2xl">Добро пожаловать в CRM</h1>
        <p className="text-muted-foreground">
          Установите приложение на Android и войдите в свой аккаунт.
        </p>
        <Button className="w-full h-12" asChild>
          <a href="/install/Deer-CRM-Calls-0.2.1.apk" download>
            <Download />
            Скачать APK
          </a>
        </Button>
      </section>
    </main>
  );
}
