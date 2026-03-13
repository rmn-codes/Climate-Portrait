function imageToPalette(image, sampleWidth = 160) {
  const canvas = document.createElement("canvas");
  canvas.width = sampleWidth;
  canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.drawImage(image, 0, 0, sampleWidth, 1);
  const { data } = context.getImageData(0, 0, sampleWidth, 1);

  const palette = [];
  for (let offset = 0; offset < data.length; offset += 4) {
    palette.push({
      r: data[offset],
      g: data[offset + 1],
      b: data[offset + 2]
    });
  }

  return palette;
}

function loadImage(path) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Unable to load stripe asset: ${path}`));
    image.src = path;
  });
}

export class StripeLoader {
  async preload(participants) {
    const generic = await this.loadAsset("./assets/stripes/generic_placeholder.svg");
    const uniqueAssets = new Map();

    await Promise.all(
      participants.map(async (profile) => {
        if (!uniqueAssets.has(profile.stripe_asset_path)) {
          uniqueAssets.set(profile.stripe_asset_path, await this.loadAsset(profile.stripe_asset_path));
        }
      })
    );

    const perPerson = new Map([["generic", generic]]);
    for (const profile of participants) {
      perPerson.set(profile.person_id, uniqueAssets.get(profile.stripe_asset_path) || generic);
    }

    return perPerson;
  }

  async loadAsset(path) {
    const image = await loadImage(path);
    return {
      path,
      image,
      palette: imageToPalette(image)
    };
  }
}
