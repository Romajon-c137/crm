import { z } from "zod";

export const storageKey = "deer:interactive-demo:v1";
const id = z.string().min(1);
const contact = z.object({
  id,
  name: id,
  city: z.string(),
  ky: z.boolean(),
  messages: z.array(z.object({ mine: z.boolean(), text: z.string() })),
});
const deal = z.object({
  id,
  title: id,
  contact: id,
  value: z.number().nonnegative(),
  stage: z.number().int().min(0).max(3),
  history: z.array(z.string()),
});
export const schema = z
  .object({
    stages: z.array(id).length(4),
    people: z.array(contact),
    deals: z.array(deal),
    tasks: z.array(
      z.object({ id, deal: id, text: id, due: z.string(), done: z.boolean() }),
    ),
  })
  .refine(
    (s) =>
      s.deals.every((d) => s.people.some((c) => c.id === d.contact)) &&
      s.tasks.every((t) => s.deals.some((d) => d.id === t.deal)),
  );
export type Data = z.infer<typeof schema>;
export type Person = z.infer<typeof contact>;
export type Deal = z.infer<typeof deal>;
export function seed(en: boolean): Data {
  const rows: [
    string,
    string,
    string,
    number,
    number,
    boolean,
    string,
    string,
    string,
  ][] = [
    [
      "Айдана Сыдыкова",
      "Бишкек",
      "Витрины для кондитерской",
      125000,
      0,
      true,
      "Саламатсызбы! Дүкөнгө эки витрина керек эле.",
      "Саламатсызбы, өлчөмдөрүн жибере аласызбы?",
      "Ооба, туурасы эки метр. Баасы канча болот?",
    ],
    [
      "Нурбек Жумабаев",
      "Ош",
      "Окна для частного дома",
      214000,
      1,
      false,
      "Добрый день! Нужны окна на два этажа.",
      "Здравствуйте! Когда удобно сделать замеры?",
      "Можно в субботу после обеда?",
    ],
    [
      "Мээрим Асанова",
      "Каракол",
      "Остекление гостевого дома",
      340000,
      2,
      true,
      "Саламатсызбы, Караколго жеткиресиздерби?",
      "Ооба, жеткиребиз. Сметаны жөнөттүм.",
      "Рахмат! Орнотуу баага киреби?",
    ],
    [
      "Азамат Токтосунов",
      "Бишкек",
      "Перегородки для офиса",
      168000,
      0,
      false,
      "Сколько стоит стеклянная перегородка?",
      "Подскажите длину и высоту.",
      "Длина 4 метра, высота 2,7. Нужна дверь.",
    ],
    [
      "Бегимай Осмонова",
      "Нарын",
      "Входная группа для кафе",
      92000,
      1,
      true,
      "Кафеге айнек эшик керек.",
      "Өлчөмүн билесизби?",
      "Бийиктиги 210 см, туурасы 90 см.",
    ],
    [
      "Эрмек Абдылдаев",
      "Токмок",
      "Фасад для шоурума",
      485000,
      2,
      false,
      "План фасада уже готов.",
      "Отправила два варианта расчёта.",
      "Второй подходит. Когда начнёте монтаж?",
    ],
    [
      "Асел Бакытова",
      "Чолпон-Ата",
      "Панорамные окна",
      295000,
      3,
      true,
      "Терезелер даярбы?",
      "Ооба, бүгүн орнотобуз.",
      "Баары сонун болду, рахмат!",
    ],
    [
      "Данияр Калыков",
      "Талас",
      "Зеркала для студии",
      57000,
      0,
      false,
      "Нужны зеркала в зал.",
      "Какой размер рассматриваете?",
      "Три полотна по два метра. Есть доставка?",
    ],
  ];
  return {
    stages: en
      ? ["Lead", "In touch", "Proposal", "Won"]
      : ["Лид", "Контакт установлен", "Предложение", "Успешно"],
    people: rows.map(([name, city, , , , ky, ...texts], i) => ({
      id: String(i),
      name,
      city,
      ky,
      messages: texts.map((text, n) => ({ text, mine: n === 1 })),
    })),
    deals: rows.map((row, i) => ({
      id: String(i),
      contact: String(i),
      title: row[2],
      value: row[3],
      stage: row[4],
      history: [en ? "Deal created" : "Сделка создана"],
    })),
    tasks: [
      "Рассчитать стоимость витрин",
      "Подтвердить замер в Оше",
      "Уточнить стоимость монтажа",
    ].map((text, i) => ({
      id: String(i),
      text,
      deal: String(i),
      due: "",
      done: false,
    })),
  };
}

export function reply(person: Person) {
  const text = person.messages.at(-1)?.text.toLowerCase() ?? "";
  if (/\d|сом|баа|цен/.test(text))
    return person.ky
      ? "Баасы туура келет. Качан жеткире аласыздар?"
      : "Цена подходит. А доставка входит в стоимость?";
  if (/салам|здрав|привет/.test(text))
    return person.ky
      ? "Саламатсызбы! Буйрутмам боюнча жаңылык барбы?"
      : "Здравствуйте! Есть новости по моему заказу?";
  if (/эртең|завтра|сегодня|бүгүн/.test(text))
    return person.ky
      ? "Түштөн кийин ыңгайлуу болот."
      : "После обеда удобно, договорились!";
  return (
    person.ky
      ? [
          "Рахмат! Дагы кандай варианттар бар?",
          "Макул, анда жообуңузду күтөм.",
          "Качан жолуксак болот?",
        ]
      : [
          "Спасибо! Когда можно обсудить детали?",
          "Хорошо, жду расчёт.",
          "Можно ещё один вариант?",
        ]
  )[person.messages.length % 3];
}
