export const MEDIA = ["FILM", "SERIES", "BOOK", "ALBUM", "EXHIBITION", "PERFORMANCE", "TRACK"] as const;
export type Medium = (typeof MEDIA)[number];

export const MEDIUM_KO: Record<Medium, string> = { FILM: "영화", SERIES: "시리즈", BOOK: "책", ALBUM: "앨범", TRACK: "곡", PERFORMANCE: "공연", EXHIBITION: "전시" };
