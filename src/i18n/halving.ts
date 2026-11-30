import type { Lang } from './ui';

export interface HalvingCopy {
  title: string;
  description: string;
  /** Accessible name of the chart; `{year}` is the latest halving. */
  chartLabel: string;
  cyclesLabel: string;
  day: string;
  /** Read to screen readers while stepping through days with the keyboard. */
  announce: string;
  /** The only label on the chart: without it, scaled prices read as real ones. */
  note: string;
  /** Follows the price chart's exchange-rate statuses when the saved currency cannot be shown. */
  showingUsd: string;
  keyboardHint: string;
  recentUnavailable: string;
  historyUnavailable: string;
}

export const halving: Record<Lang, HalvingCopy> = {
  en: {
    title: 'Halving Cycles',
    description: 'Bitcoin’s price after each halving, day by day, with every cycle starting from the price of the latest halving.',
    chartLabel: 'Bitcoin price after each halving by day, scaled to the {year} halving, on a logarithmic scale',
    cyclesLabel: 'Halving cycles',
    day: 'Day {day}',
    announce: '{year}: {price}, {multiple} the halving price',
    note: 'Each cycle is scaled to start at the {year} halving’s price of {price}.',
    keyboardHint: 'Use the arrow keys to step through days.',
    recentUnavailable: 'Recent prices unavailable. Showing history through {date}.',
    showingUsd: 'Showing prices in US dollars.',
    historyUnavailable: 'Price history unavailable.',
  },
  es: {
    title: 'Ciclos del halving',
    description: 'El precio de Bitcoin después de cada halving, día a día, con cada ciclo partiendo del precio del último halving.',
    chartLabel: 'Precio de Bitcoin por día después de cada halving, escalado al halving de {year}, en escala logarítmica',
    cyclesLabel: 'Ciclos del halving',
    day: 'Día {day}',
    announce: '{year}: {price}, {multiple} el precio del halving',
    note: 'Cada ciclo se escala para empezar en el precio del halving de {year}: {price}.',
    keyboardHint: 'Usa las flechas para recorrer los días.',
    recentUnavailable: 'Precios recientes no disponibles. Se muestra el historial hasta el {date}.',
    showingUsd: 'Se muestran los precios en dólares estadounidenses.',
    historyUnavailable: 'Historial de precios no disponible.',
  },
  'pt-BR': {
    title: 'Ciclos do halving',
    description: 'O preço do Bitcoin depois de cada halving, dia a dia, com cada ciclo partindo do preço do último halving.',
    chartLabel: 'Preço do Bitcoin por dia depois de cada halving, escalado para o halving de {year}, em escala logarítmica',
    cyclesLabel: 'Ciclos do halving',
    day: 'Dia {day}',
    announce: '{year}: {price}, {multiple} o preço do halving',
    note: 'Cada ciclo é escalado para começar no preço do halving de {year}: {price}.',
    keyboardHint: 'Use as setas para percorrer os dias.',
    recentUnavailable: 'Preços recentes indisponíveis. Mostrando o histórico até {date}.',
    showingUsd: 'Mostrando os preços em dólares americanos.',
    historyUnavailable: 'Histórico de preços indisponível.',
  },
  fr: {
    title: 'Cycles du halving',
    description: 'Le cours du Bitcoin après chaque halving, jour après jour, chaque cycle partant du cours du dernier halving.',
    chartLabel: 'Cours du Bitcoin par jour après chaque halving, ramené au halving de {year}, sur une échelle logarithmique',
    cyclesLabel: 'Cycles du halving',
    day: 'Jour {day}',
    announce: '{year} : {price}, {multiple} le cours du halving',
    note: 'Chaque cycle est ramené pour partir du cours du halving de {year} : {price}.',
    keyboardHint: 'Utilise les flèches pour parcourir les jours.',
    recentUnavailable: 'Cours récents indisponibles. Historique affiché jusqu’au {date}.',
    showingUsd: 'Cours affichés en dollars américains.',
    historyUnavailable: 'Historique des cours indisponible.',
  },
  de: {
    title: 'Halving-Zyklen',
    description: 'Der Bitcoin-Kurs nach jedem Halving, Tag für Tag, wobei jeder Zyklus beim Kurs des letzten Halvings beginnt.',
    chartLabel: 'Bitcoin-Kurs pro Tag nach jedem Halving, skaliert auf das Halving {year}, auf einer logarithmischen Skala',
    cyclesLabel: 'Halving-Zyklen',
    day: 'Tag {day}',
    announce: '{year}: {price}, {multiple} des Halving-Kurses',
    note: 'Jeder Zyklus ist so skaliert, dass er beim Kurs des Halvings {year} von {price} beginnt.',
    keyboardHint: 'Mit den Pfeiltasten gehst du durch die Tage.',
    recentUnavailable: 'Aktuelle Kurse nicht verfügbar. Kursverlauf bis {date}.',
    showingUsd: 'Kurse werden in US-Dollar angezeigt.',
    historyUnavailable: 'Kursverlauf nicht verfügbar.',
  },
  it: {
    title: 'Cicli di halving',
    description: 'Il prezzo di Bitcoin dopo ogni halving, giorno per giorno, con ogni ciclo che parte dal prezzo dell’ultimo halving.',
    chartLabel: 'Prezzo di Bitcoin per giorno dopo ogni halving, riportato all’halving del {year}, su scala logaritmica',
    cyclesLabel: 'Cicli di halving',
    day: 'Giorno {day}',
    announce: '{year}: {price}, {multiple} il prezzo dell’halving',
    note: 'Ogni ciclo è riportato per partire dal prezzo dell’halving del {year}: {price}.',
    keyboardHint: 'Usa le frecce per scorrere i giorni.',
    recentUnavailable: 'Prezzi recenti non disponibili. Storico mostrato fino al {date}.',
    showingUsd: 'Prezzi mostrati in dollari statunitensi.',
    historyUnavailable: 'Storico dei prezzi non disponibile.',
  },
  ru: {
    title: 'Циклы халвинга',
    description: 'Курс Bitcoin после каждого халвинга, день за днём: каждый цикл начинается с курса последнего халвинга.',
    chartLabel: 'Курс Bitcoin по дням после каждого халвинга, приведённый к халвингу {year} года, на логарифмической шкале',
    cyclesLabel: 'Циклы халвинга',
    day: 'День {day}',
    announce: '{year}: {price}, {multiple} от курса в день халвинга',
    note: 'Каждый цикл приведён к курсу халвинга {year} года — {price}.',
    keyboardHint: 'Листай дни клавишами со стрелками.',
    recentUnavailable: 'Свежие цены недоступны. История показана до {date}.',
    showingUsd: 'Цены показаны в долларах США.',
    historyUnavailable: 'История курса недоступна.',
  },
  tr: {
    title: 'Halving Döngüleri',
    description: 'Her halving’den sonra Bitcoin fiyatı, gün gün; her döngü son halving’in fiyatından başlar.',
    chartLabel: 'Her halving’den sonra günlük Bitcoin fiyatı, {year} halving’ine ölçeklenmiş, logaritmik ölçekte',
    cyclesLabel: 'Halving döngüleri',
    day: '{day}. gün',
    announce: '{year}: {price}, halving fiyatının {multiple} katı',
    note: 'Her döngü, {year} halving’indeki {price} fiyatından başlayacak şekilde ölçeklenir.',
    keyboardHint: 'Günler arasında ok tuşlarıyla gezin.',
    recentUnavailable: 'Son fiyatlar kullanılamıyor. Geçmiş {date} tarihine kadar gösteriliyor.',
    showingUsd: 'Fiyatlar ABD doları cinsinden gösteriliyor.',
    historyUnavailable: 'Fiyat geçmişi kullanılamıyor.',
  },
  vi: {
    title: 'Chu kỳ halving',
    description: 'Giá Bitcoin sau mỗi lần halving, theo từng ngày, với mỗi chu kỳ bắt đầu từ giá của lần halving gần nhất.',
    chartLabel: 'Giá Bitcoin theo ngày sau mỗi lần halving, quy về halving năm {year}, trên thang logarit',
    cyclesLabel: 'Các chu kỳ halving',
    day: 'Ngày {day}',
    announce: '{year}: {price}, {multiple} giá lúc halving',
    note: 'Mỗi chu kỳ được quy về giá halving năm {year}: {price}.',
    keyboardHint: 'Dùng các phím mũi tên để xem từng ngày.',
    recentUnavailable: 'Không có giá gần đây. Đang hiển thị lịch sử đến {date}.',
    showingUsd: 'Đang hiển thị giá bằng đô la Mỹ.',
    historyUnavailable: 'Không có lịch sử giá.',
  },
  ja: {
    title: '半減期サイクル',
    description: '各半減期後のビットコイン価格を日ごとに表示。すべてのサイクルが直近の半減期の価格から始まります。',
    chartLabel: '各半減期後の日ごとのビットコイン価格（{year}年の半減期に換算、対数スケール）',
    cyclesLabel: '半減期サイクル',
    day: '{day}日目',
    announce: '{year}年：{price}、半減期価格の{multiple}',
    note: '各サイクルは{year}年の半減期の価格 {price} から始まるように換算しています。',
    keyboardHint: '矢印キーで日を移動できます。',
    recentUnavailable: '最新の価格を取得できません。{date}までの履歴を表示しています。',
    showingUsd: '価格を米ドルで表示しています。',
    historyUnavailable: '価格履歴を取得できません。',
  },
};
