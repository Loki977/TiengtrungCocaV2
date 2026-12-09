export const camVolumes = [1, 2, 3, 4, 5];

export function selectedCamVolume(params) {
  if (params.get('bo') !== 'cam') return null;
  const volume = Number(params.get('tap'));
  return camVolumes.includes(volume) ? volume : 3;
}
