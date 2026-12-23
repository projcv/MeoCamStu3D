export const EMOTION_LIST = ["calm", "happy", "surprised", "scared", "thinking"];

export const EMOTION_LABELS_VI = {
  calm: "Bình tĩnh",
  happy: "Vui vẻ",
  surprised: "Ngạc nhiên",
  scared: "Hoảng hốt",
  thinking: "Suy tư",
};

export const ANGLE_PRESETS = {
  front: {
    id: "front",
    labelVi: "Chính diện (0°)",
    cameraYawRad: 0,
  },
  "three-quarter-left": {
    id: "three-quarter-left",
    labelVi: "Nghiêng trái 3/4 (-30°)",
    cameraYawRad: -0.52,
  },
  "three-quarter-right": {
    id: "three-quarter-right",
    labelVi: "Nghiêng phải 3/4 (+30°)",
    cameraYawRad: 0.52,
  },
};

export const CHARACTER_PRESETS = {
  meo: {
    id: "meo",
    displayName: "Méo Cam",
    subtitleVi: "Nhân vật chính · Mèo cam năng động",
    species: "cat",
    allowedAngles: ["front", "three-quarter-left", "three-quarter-right"],
    colors: {
      furPrimary: "#F26B1D",
      furStripe: "#C64509",
      furBelly: "#FFF3E2",
      earInner: "#FFA6B8",
      nose: "#FF6478",
      iris: "#A65314",
      pupil: "#1B1410",
      blush: "#FF7D7D",
      mouthInner: "#5C1B28",
      tongue: "#FF7B94",
      whisker: "#2A211C",
      outfitMain: "#2A9D8F",
      outfitAccent: "#F7EDE2",
      pants: "#263241",
      shoeMain: "#F26B1D",
      shoeSole: "#FBF8F3",
      scarf: null,
    },
    proportions: {
      headScaleX: 1.08,
      headScaleY: 0.96,
      headScaleZ: 0.98,
      earHeight: 0.34,
      earRadius: 0.16,
      earTiltZ: 0.28,
    },
  },
  ban: {
    id: "ban",
    displayName: "Bạn Nhỏ",
    subtitleVi: "Nhân vật phụ ngẫu nhiên · Bạn tai dài thân thiện",
    species: "bunny",
    allowedAngles: ["front", "three-quarter-left", "three-quarter-right"],
    colors: {
      furPrimary: "#F4EDE3",
      furStripe: "#D4A373",
      furBelly: "#FFFBF5",
      earInner: "#F8B4C4",
      nose: "#F2798F",
      iris: "#3E6B94",
      pupil: "#1A1E26",
      blush: "#FF9696",
      mouthInner: "#5E1D2B",
      tongue: "#FF849B",
      whisker: "#4B3F37",
      outfitMain: "#3B6EA5",
      outfitAccent: "#F4B942",
      pants: "#2E3A4A",
      shoeMain: "#3B6EA5",
      shoeSole: "#FFFFFF",
      scarf: "#F4B942",
    },
    proportions: {
      headScaleX: 1.03,
      headScaleY: 0.99,
      headScaleZ: 0.98,
      earHeight: 0.56,
      earRadius: 0.11,
      earTiltZ: 0.22,
    },
  },
};

export function getCharacterPreset(characterId) {
  return CHARACTER_PRESETS[characterId] ?? CHARACTER_PRESETS.meo;
}
