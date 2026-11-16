// SPDX-License-Identifier: MIT
// Copyright contributors to the kepler.gl project

import * as React from 'react';
import {useState, useEffect} from 'react';
import ReactDOM from 'react-dom/client';
import {Provider, useDispatch, useSelector} from 'react-redux';
import {ThemeProvider} from 'styled-components';
import 'maplibre-gl/dist/maplibre-gl.css';

import {addDataToMap, wrapTo} from '@kepler.gl/actions';
import KeplerGl from '@kepler.gl/components';
import {theme} from '@kepler.gl/styles';
import {initApplicationConfig} from '@kepler.gl/utils';

import {localBasemap} from './basemap';
import {LAYERS, MAP_ID, localData} from './layers';
import {LayerLegend} from './layer-legend';
import {selectActiveLayer, store, switchLayer} from './map-store';

initApplicationConfig({
  enableAnnotations: false,
  showReleaseBanner: false
});

function useWindowSize() {
  const [size, setSize] = useState({width: window.innerWidth, height: window.innerHeight});
  useEffect(() => {
    const onResize = () => setSize({width: window.innerWidth, height: window.innerHeight});
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return size;
}

const App = () => {
  const dispatch = useDispatch();
  const {width, height} = useWindowSize();
  const activeLayer = useSelector(selectActiveLayer);

  return (
    <>
      <KeplerGl
        mapboxApiAccessToken=""
        mapStylesReplaceDefault
        mapStyles={[localBasemap]}
        id={MAP_ID}
        width={width}
        height={height}
        readOnly
        onKeplerGlInitialized={() => dispatch(wrapTo(MAP_ID, addDataToMap(localData)))}
      />
      <aside className="overlay">
        <div role="group" aria-label="图层">
          {LAYERS.map(({id, label}) => (
            <button
              key={id}
              type="button"
              aria-pressed={activeLayer === id}
              disabled={!activeLayer}
              onClick={() => switchLayer(dispatch, activeLayer, id)}
            >
              {label}
            </button>
          ))}
        </div>
        <LayerLegend />
      </aside>
    </>
  );
};

const Root = () => (
  <Provider store={store}>
    <ThemeProvider theme={theme}>
      <App />
    </ThemeProvider>
  </Provider>
);

const container = document.getElementById('root');
const root = ReactDOM.createRoot(container!);
root.render(<Root />);
