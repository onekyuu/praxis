// SPDX-License-Identifier: MIT

import type {addDataToMap} from '@kepler.gl/actions';

export const MAP_ID = 'map';

export const MAP_COLORS = {
  green: '#2e7d32',
  orange: '#ef6c00',
  red: '#c62828',
  blue: '#1565c0',
  purple: '#6a1b9a'
} as const;

export const LAYERS = [
  {
    id: 'capacity',
    label: '运力',
    colorMap: [
      ['ample', MAP_COLORS.green],
      ['strained', MAP_COLORS.orange],
      ['full', MAP_COLORS.red]
    ]
  },
  {
    id: 'risk',
    label: '风险',
    colorMap: [
      ['low', MAP_COLORS.blue],
      ['medium', MAP_COLORS.purple],
      ['high', MAP_COLORS.red]
    ]
  }
] as const;

export type LayerId = (typeof LAYERS)[number]['id'];

const DATA_ID = 'route-stops';

export const localData: Parameters<typeof addDataToMap>[0] = {
  datasets: {
    info: {id: DATA_ID, label: '停靠点'},
    data: {
      fields: [
        {name: 'latitude', type: 'real'},
        {name: 'longitude', type: 'real'},
        {name: 'capacity', type: 'string'},
        {name: 'risk', type: 'string'}
      ],
      rows: [
        [37.773, -122.429, 'ample', 'high'],
        [37.779, -122.419, 'strained', 'low'],
        [37.785, -122.408, 'full', 'medium']
      ]
    }
  },
  options: {centerMap: false, readOnly: true, autoCreateLayers: false},
  config: {
    version: 'v1',
    config: {
      mapState: {latitude: 37.779, longitude: -122.419, zoom: 12.3},
      visState: {
        layers: LAYERS.map(({id, label, colorMap}) => ({
          id,
          type: 'point',
          config: {
            dataId: DATA_ID,
            label,
            columns: {lat: 'latitude', lng: 'longitude'},
            isVisible: id === 'capacity',
            visConfig: {
              radius: 12,
              opacity: 1,
              colorRange: {
                name: label,
                type: 'custom',
                category: 'Custom',
                colors: colorMap.map(([, color]) => color),
                colorMap: colorMap.map(([category, color]) => [category, color])
              }
            }
          },
          visualChannels: {
            colorField: {name: id, type: 'string'},
            colorScale: 'customOrdinal'
          }
        }))
      }
    }
  }
};
