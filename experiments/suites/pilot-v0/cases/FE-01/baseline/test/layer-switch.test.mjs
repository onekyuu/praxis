// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import {test} from 'node:test';
import {addDataToMap, registerEntry, wrapTo} from '@kepler.gl/actions';

import {localData, MAP_ID} from '../src/layers';
import {selectActiveLayer, store, switchLayer} from '../src/map-store';

test('loads local data and switches the visible Kepler.gl layer in both directions', {timeout: 5_000}, async () => {
  store.dispatch(registerEntry({id: MAP_ID, mapStylesReplaceDefault: true}));
  const loaded = new Promise(resolve => {
    const unsubscribe = store.subscribe(() => {
      if (selectActiveLayer(store.getState())) {
        unsubscribe();
        resolve();
      }
    });
  });
  store.dispatch(wrapTo(MAP_ID, addDataToMap(localData)));
  await loaded;

  function checkLayer(id) {
    const state = store.getState();
    const visible = state.keplerGl[MAP_ID].visState.layers.filter(layer => layer.config.isVisible);
    assert.deepEqual(visible.map(layer => layer.id), [id]);
    assert.equal(selectActiveLayer(state), id);
  }

  checkLayer('capacity');
  switchLayer(store.dispatch, 'capacity', 'risk');
  checkLayer('risk');
  switchLayer(store.dispatch, 'risk', 'capacity');
  checkLayer('capacity');
});
