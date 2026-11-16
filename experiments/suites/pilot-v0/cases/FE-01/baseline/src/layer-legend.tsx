// SPDX-License-Identifier: MIT

import * as React from 'react';
import {
  LegendColorDisplayFactory,
  LegendRowEditorFactory,
  LegendRowFactory,
  ResetColorLabelFactory
} from '@kepler.gl/components';

import {MAP_COLORS} from './layers';

const LegendRow = LegendRowFactory(
  LegendColorDisplayFactory(),
  LegendRowEditorFactory(),
  ResetColorLabelFactory()
);

const capacityLegend = [
  {id: 'ample', label: '充足', color: MAP_COLORS.green},
  {id: 'strained', label: '紧张', color: MAP_COLORS.orange},
  {id: 'full', label: '满载', color: MAP_COLORS.red}
];

export function LayerLegend() {
  return (
    <section aria-label="图例">
      <h2>图例</h2>
      <ul>
        {capacityLegend.map(({id, label, color}) => (
          <li key={id}>
            <LegendRow color={color} displayLabel label={label} />
          </li>
        ))}
      </ul>
    </section>
  );
}
