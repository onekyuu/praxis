// SPDX-License-Identifier: MIT
// Copyright contributors to the kepler.gl project

import {layerToggleVisibility, wrapTo} from '@kepler.gl/actions';
import {keplerGlReducer, enhanceReduxMiddleware} from '@kepler.gl/reducers';
import type {KeplerGlState} from '@kepler.gl/reducers';
import {applyMiddleware, combineReducers, compose, createStore} from 'redux';
import type {Dispatch, Reducer} from 'redux';

import {localBasemap} from './basemap';
import {LAYERS, MAP_ID} from './layers';
import type {LayerId} from './layers';

const reducers = combineReducers({
  keplerGl: keplerGlReducer.initialState({
    uiState: {
      readOnly: true,
      currentModal: null
    },
    mapStyle: {
      styleType: localBasemap.id
    }
  }) as Reducer<Record<string, KeplerGlState | undefined>>
});

const middleWares = enhanceReduxMiddleware([]);
const enhancers = applyMiddleware(...middleWares);
export const store = createStore(reducers, {}, compose(enhancers));
type RootState = ReturnType<typeof store.getState>;

export function selectActiveLayer(state: RootState) {
  const mapLayers = state.keplerGl[MAP_ID]?.visState.layers;
  return LAYERS.find(({id}) =>
    mapLayers?.some(layer => layer.id === id && layer.config.isVisible)
  )?.id;
}

export function switchLayer(dispatch: Dispatch, active: LayerId | undefined, id: LayerId) {
  if (!active || active === id) return;
  dispatch(wrapTo(MAP_ID, layerToggleVisibility(active, false)));
  dispatch(wrapTo(MAP_ID, layerToggleVisibility(id, true)));
}
