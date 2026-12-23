// Words of the game in other languages: type names, so that a card gets the colors, shape and so on of its
// types whatever language they are typed in, and the "+1 Card" bonuses that print bold. Collected from the
// Dominion Strategy Wiki (docs/sources.md). The card itself always shows what was typed.

/** Every type that changes something about a card, or is named on the wiki. English names come first where two
 *  languages use one word for different types. */
const TYPES: Record<string, string> = {
  Action: "Akce, Actie, Toiminta, Aktion, פעולה, Azione, アクション, 액션, Akcja, Ação, Actiune, Действие, Akcija, Acción, Дія, 行動, Akció",
  Treasure: "Peníze, Geld, Raha, Trésor, אוצר, Tesoro, 財宝, 재물, Skarb, Tesouro, Tezaur, Сокровище, Blago, Skatt, Скарб",
  Victory: "Vítězné body, Overwinning, Piste, Victoire, Punkte, ניצחון, Vittoria, 勝利点, 승점, Zwycięstwo, Vitória, Victorie, Победа, Pobedonosna, Victoria, Seger, Перемога",
  Curse: "Kletba, Vloek, Kirous, Malédiction, Fluch, Κατάρα, קללה, Átok, Maledizione, 呪い, 저주, Forbannelse, Klątwa, Maldição, Blestem, Kletva, Maldición, Förbannelse, Прокляття, Проклятие, 詛咒",
  Reaction: "Reakce, Reactie, Vastaveto, Réaction, Reaktion, הגנה, Reazione, リアクション, 반응, Reakcja, Reação, Реакция, Odbrana, Reacción, Реакція",
  Duration: "Dlouhodobá, Duurzaam, Toistuva, Durée, Dauer, 持続, 지속, Następstwo, Длительность, Долгое, Продление, Duración",
  Reserve: "Reservi, Réserve, Rezerwa, Запас",
  Ruins: "Ruina, Ruïne, Raunio, Ruine, 廃墟, Руины, Ruinas",
  Shelter: "Útočiště, Onderdak, Suoja, Refuge, Unterschlupf, 避難所, Убежище, Cobijo",
  Night: "Nuit, Nacht, Noc, Ночь",
  Attack: "Útok, Aanval, Hyökkäys, Attaque, Angriff, התקפה, Attacco, アタック, 공격, Atak, Ataque, Atac, Атака, Napad",
  Traveller: "Reiziger, Matkaaja, Itinérant, Reisender, Podróżnik, Путешественник",
  Heirloom: "傳家寶, Patrimoine, Erbstück, 家宝, Pamiątka, Наследие",
  Learning: "Lernen",
  Looter: "Plenitel, Plunderaar, Ryöstäjä, Pillard, Plündern, Грабитель, Saqueador",
  Knight: "Rytíř, Ridder, Ritari, Chevalier, Ritter, 騎士, 기사, Caballero",
  Castle: "Kasteel, Linna, Schloss, Zamek, Замок",
  Command: "Ordre, Befehl, 命令, Rozkaz",
  Fate: "Destin, Segen, 幸運, Los, Судьба",
  Doom: "Fatalité, Unheil, Fatum, Рок",
  Spirit: "Esprit, Erscheinung, Duch, Дух",
  Zombie: "ゾンビ, Зомби",
  Gathering: "Verzamel, Keräävä, Collecte, Sammlung, Gromadzenie, Скопление",
  Liaison: "Kontakt, 連携",
  Omen: "Signe, 前兆",
  Shadow: "Ombre, Schatten, 影",
  Prize: "Odměna, Prijs, Palkinto, Prix, Preis, Premio, Nagroda, Трофей",
  Reward: "Récompense, Belohnung",
  Loot: "Buit, Trophée, Kostbarkeit, Łup",
  Event: "Gebeurtenis, Événement, Ereignis, イベント, Zdarzenie, Событие",
  Landmark: "Bezienswaardigheid, Bezienswaardigheden, Maamerkki, Landmarke, ランドマーク, Krajobraz, Веха",
  Project: "Projekt, 프로젝트, Proyecto",
  Way: "Spoor, Weg, 習性, Путь",
  Ally: "Bondgenoot, Verbündeter, 동맹",
  Trait: "Eigenschap, Merkmal, Cecha",
  Prophecy: "Prophétie, Prophezeiung, 予言",
  State: "Zustand, Stan, Состояние",
  Artifact: "Artefact, Artefakt, 공예품, Objeto",
  Boon: "祝福, Gunst, Gunsten, Aubaine, Gabe, Gaben, Łaska, Благодеяние",
  Hex: "Spreuk, Sortilège, Plage, 呪詛, Urok, Порча",
  Study: "Studium",
};

/** Capitals and accents don't matter: French capitals often go without. */
const plainWord = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const ENGLISH = new Map<string, string>();
for (const t of Object.keys(TYPES)) ENGLISH.set(plainWord(t), t);
for (const [t, words] of Object.entries(TYPES)) for (const w of words.split(", ")) if (!ENGLISH.has(plainWord(w))) ENGLISH.set(plainWord(w), t);

/** The game's English name of a type; one that isn't known stays as it is. */
export const englishType = (type: string): string => ENGLISH.get(plainWord(type)) ?? type;

// What follows "+1", in the forms the cards have (singular|plural). French "Action" and Swedish "Actions" are
// covered by the English rule.
const BONUS = [
  "Karten?|Aktion(?:en)?|Kauf|Käufe|Taler|Dorfbewohner|Gefallen", // German
  "Kaart(?:en)?|Acties?|Aanschaf|Geldkist(?:en)?|Dorpsbewoners?|Dienst(?:en)?", // Dutch
  "Cartes?|Achats?|Coffres?|Villageois|Faveurs?", // French
  "Cartas?|Acci(?:ón|ones)|Compras?|Arcas|Aldeanos?", // Spanish
  "Aç(?:ão|ões)", // Portuguese, with Carta and Compra
  "Acquist[oi]", // Italian
  "kart[aęy]|akcj[aei]|zakupy?|Fundusze?|Wieśniak(?:ów)?", // Polish
  "akce|nákupy?", // Czech, with karta and karty
  "kártya|akció|vásárlás", // Hungarian
  "kortti|korttia|toimintaa?", // Finnish
  "Kort|Köp", // Swedish
  "Kart[ae]|Akcij[ae]|Kupovina", // Serbian
  "c[ăǎ]r[țţ]i|ac[țţ]iun[ei]|achizi[țţ]ie", // Romanian, with carte
  "Карт[аы]|Действи[ея]|Покупка", // Russian
  "карти|ді[яї]|купівля", // Ukrainian, with карта
  "קלף|קלפים|פעולה|פעולות|רכישה", // Hebrew
].join("|");
// written without spaces between words, so what comes after doesn't matter
const BONUS_CJK = "カードを引く|カードを購入|アクション|購入|コイントークン|村人トークン|好意|卡片|行動|購買";
/** A hyphen after it makes it part of a longer word, such as a token's name. */
const END = "(?![\\p{L}-])";

/** Bold in other languages. Their "Setup:" and "Overpay:" are plain on the printed cards. */
export const FOREIGN_BOLD: RegExp[] = [
  new RegExp(`[+＋] ?(?:\\d+|X) (?:${BONUS})${END}`, "giu"),
  // +Aktionen, any number of them
  new RegExp(`\\+ ?(?:Karten|Aktionen|Kaarten|Acties|Cartes|Cartas|Acciones)${END}`, "gu"),
  new RegExp(`[+＋] ?\\d+ ?(?:${BONUS_CJK})`, "gu"),
  /\+ ?(?:카드 ?\d+장|액션 ?\d+번|구입 ?\d+번|(?:동전|주민) 토큰 ?\d+개)/gu,
  // Favors are bold by themselves too in these
  /(?<![\p{L}\d])(?:\d+ )?(?:Dienst(?:en)?|Faveurs?)(?![\p{L}-])/gu,
  /好意\d+/gu,
];
