// 학술 글을 읽는 사람에게 맞게 위키백과 문서에 점수를 준다 (맥판 Academic.swift와 같은 규칙).
const ACADEMIC = [
  "사회학", "철학", "심리학", "경제학", "정치학", "언론학", "커뮤니케이션", "미디어", "인류학", "언어학", "교육학",
  "역사학", "법학", "경영학", "문화연구", "문화 연구", "윤리학", "인지과학", "통계학", "논리학", "미학", "신학",
  "개념", "이론", "현상", "효과", "용어", "학파", "사상", "주의", "학자", "철학자", "사회학자", "경제학자",
  "sociology", "philosophy", "psychology", "economics", "political", "politics", "media", "communication",
  "anthropology", "linguistics", "education", "history", "law", "ethics", "aesthetics", "cognitive",
  "concept", "theory", "phenomenon", "effect", "term", "school of thought", "ideology", "sociologist",
  "philosopher", "economist", "scholar", "academic",
];
const MEDIA = [
  "영화", "음반", "앨범", "노래", "싱글", "드라마", "게임", "만화", "애니메이션", "소설", "가수", "밴드", "그룹",
  "텔레비전", "방송 프로그램", "예능", "등장인물", "캐릭터", "스마트폰", "축구", "야구", "농구", "선수", "브랜드",
  "film", "album", "song", "single", "band", "tv series", "television series", "video game", "novel", "manga",
  "anime", "episode", "character", "musician", "singer", "rapper", "footballer", "smartphone", "brand", "company",
];

export function academicScore(title, description) {
  let text = (description || "").toLowerCase();
  const m = /\(([^)]*)\)$/.exec(title || "");
  if (m) text += " " + m[0].toLowerCase();
  if (!text.trim()) return 0;
  if (MEDIA.some((w) => text.includes(w))) return -3;
  if (ACADEMIC.some((w) => text.includes(w))) return 2;
  return 0;
}
