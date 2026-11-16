// SPDX-License-Identifier: MIT

export const localBasemap = {
  id: 'local',
  label: '本地底图',
  style: {
    version: 8,
    sources: {
      route: {
        type: 'geojson',
        data: {
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'LineString',
            coordinates: [
              [-122.441, 37.766],
              [-122.429, 37.773],
              [-122.419, 37.779],
              [-122.408, 37.785],
              [-122.398, 37.791]
            ]
          }
        }
      }
    },
    layers: [
      {id: 'background', type: 'background', paint: {'background-color': '#e6e9e3'}},
      {
        id: 'route',
        type: 'line',
        source: 'route',
        paint: {'line-color': '#77888c', 'line-width': 3}
      }
    ]
  }
};
