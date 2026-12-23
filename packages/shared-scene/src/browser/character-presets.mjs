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
    subtitleVi: "Nhân vật chính · Mèo trắng đội mũ tai cam phong cách 2D-in-3D",
    species: "cat",
    allowedAngles: ["front", "three-quarter-left", "three-quarter-right"],
    colors: {
      skinBase: "#FAF6F0",
      hatMain: "#FF6B00",
      hatShade: "#E05500",
      ink: "#141418",
      nose: "#F4978E",
      blush: "#F9B4B4",
      mouthInner: "#6B1D2C",
      tongue: "#FF849B",
      collar: "#FF6B00",
      outfitMain: "#222733",
      outfitStripe: "#FF6B00",
      outfitAccent: "#F7EDE2",
      pants: "#1F2430",
      shoeMain: "#FF6B00",
      shoeSole: "#FFFFFF",
      tailMain: "#FF6B00",
      tailTip: "#FAF6F0",
    },
    proportions: {
      headScaleX: 1.04,
      headScaleY: 0.96,
      headScaleZ: 0.98,
    },
  },
  ban: {
    id: "ban",
    displayName: "Bạn Nhỏ",
    subtitleVi: "Nhân vật phụ ngẫu nhiên · Bạn tai dài mũ xanh phong cách 2D-in-3D",
    species: "bunny",
    allowedAngles: ["front", "three-quarter-left", "three-quarter-right"],
    colors: {
      skinBase: "#FFF8EE",
      hatMain: "#3478C6",
      hatShade: "#245B9E",
      ink: "#141418",
      nose: "#F28B9C",
      blush: "#FFB6BE",
      mouthInner: "#6B1D2C",
      tongue: "#FF8DA3",
      collar: "#F4B942",
      outfitMain: "#2C4B78",
      outfitStripe: "#F4B942",
      outfitAccent: "#FFF8EE",
      pants: "#253142",
      shoeMain: "#3478C6",
      shoeSole: "#FFFFFF",
      tailMain: "#FFF8EE",
      tailTip: "#F4B942",
    },
    proportions: {
      headScaleX: 1.02,
      headScaleY: 0.97,
      headScaleZ: 0.98,
    },
  },
};

export function getCharacterPreset(characterId) {
  return CHARACTER_PRESETS[characterId] ?? CHARACTER_PRESETS.meo;
}
