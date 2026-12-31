import createMiddleware from "next-intl/middleware";
import { routing } from "./i18n/routing";

// Proxy (ex-middleware) отвечает ТОЛЬКО за locale-routing.
//
// Server-side auth-gating убран намеренно: auth-куки (accessToken/refreshToken)
// ставит Railway-backend на своём домене (cross-origin, SameSite=None), поэтому
// Vercel-edge их не видит — любая проверка request.cookies здесь ложно-отрицательна
// и редиректила бы на /login даже реально залогиненных пользователей.
//
// TenantStatusGate в (dashboard)/layout.tsx проверяет /auth/workspaces до
// монтирования страниц CRM. Axios и Socket.IO используют контекст выбранного
// пространства, а бэкенд проверяет его для каждого защищённого запроса.
export default createMiddleware(routing);

export const config = {
  // Пропускаем API-проксирование, служебные пути Next/Vercel, файлы с расширением
  // и отдельное дерево platform-admin (вне [locale], без i18n).
  matcher: ['/((?!api|_next|_vercel|platform-admin|.*\\..*).*)'],
};
