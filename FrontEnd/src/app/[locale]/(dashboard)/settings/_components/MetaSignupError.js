export function signupError(a, msg) {
  let m = JSON.stringify(a?.response?.data || {}),
    status = a?.response?.status;
  const match = m.match(
    /WA_(AUTH|PHONE|REGISTER|SUBSCRIBE|SAVE)_(TIMEOUT|HTTP|NETWORK|FORMAT)_(\d+)_(\d+)_(\d+)/,
  );
  if (match) {
    const [, stage, kind, http, code, sub] = match;
    const part = {
      AUTH: msg("Обмен кода входа", "Authorization"),
      PHONE: msg("Проверка номера", "Number lookup"),
      REGISTER: msg("Регистрация номера", "Number registration"),
      SUBSCRIBE: msg("Подписка на сообщения", "Webhook subscription"),
      SAVE: msg("Сохранение в CRM", "Saving connection"),
    }[stage];
    const why = {
      TIMEOUT:
        stage === "SAVE"
          ? msg("истекло время сохранения", "database timeout")
          : msg("истекли 2 минуты ожидания Meta", "2-minute Meta timeout"),
      NETWORK: msg("нет соединения с Meta", "network failure"),
      FORMAT: msg("неожиданный формат ответа Meta", "unexpected Meta response"),
      HTTP: msg("Meta отклонила запрос", "Meta rejected the request"),
    }[kind];
    const hint =
      code === "133005"
        ? msg("Проверьте PIN этого номера.", "Check the PIN for this number.")
        : http === "429" || code === "133016"
          ? msg(
              "Лимит попыток. Не повторяйте сразу.",
              "Too many attempts. Wait before retrying.",
            )
          : stage === "AUTH"
            ? msg("Повторите вход в Meta.", "Sign in to Meta again.")
            : msg(
                "Проверьте статус в WhatsApp Manager. Выбирайте существующий номер.",
                "Check WhatsApp Manager and use the existing number.",
              );
    return (
      part +
      " — " +
      why +
      ". " +
      hint +
      " [" +
      stage +
      (kind === "HTTP" ? "" : " · " + kind) +
      (+http ? " · HTTP " + http : "") +
      (+code ? " · Meta " + code : "") +
      (+sub ? "/" + sub : "") +
      "]"
    );
  }
  if (a?.code === "ECONNABORTED" || a?.code === "ETIMEDOUT")
    return msg(
      "CRM не ответила вовремя. Обновите список номеров перед повтором.",
      "CRM timed out. Refresh numbers before retrying.",
    );
  if (a?.code === "ERR_NETWORK")
    return msg(
      "Нет связи с CRM. Проверьте интернет и обновите страницу.",
      "CRM unreachable. Check the network and reload.",
    );
  if (m.includes("META_PHONE_MISMATCH"))
    return msg(
      "В Meta выбран другой номер. Проверьте код страны и номер.",
      "The selected Meta number does not match.",
    );
  if (m.includes("META_PIN_REQUIRED"))
    return msg(
      "Номер ожидает регистрации. Повторите подключение с шестизначным PIN для этого номера.",
      "Registration pending. Retry with the six-digit PIN for this number.",
    );
  if (m.includes("META_NUMBER_UNAVAILABLE"))
    return msg(
      "Проверьте подтверждение номера в WhatsApp Manager и выбранный режим подключения.",
      "Check number verification in WhatsApp Manager and your connection mode.",
    );
  if (status === 502)
    return msg(
      "Не удалось завершить обмен с Meta. Проверьте список номеров и повторите вход с существующим аккаунтом.",
      "Meta connection failed. Check the list and reconnect the existing account.",
    );
  if (status === 409)
    return msg(
      "Этот номер уже подключён. Проверьте выбранную компанию.",
      "Number already linked. Check the selected workspace.",
    );
  if (status === 403)
    return msg(
      "Проверьте права администратора и начните подключение заново.",
      "Check administrator access and restart the connection.",
    );
  return null;
}
