// Registo de módulos da app. Para adicionar uma secção nova:
//   1. cria js/modules/<nome>.js (ver README > "Adicionar um módulo")
//   2. importa-o aqui e junta-o ao array
//   3. adiciona a entrada do menu em js/navigation/menu.js

import dashboard from './dashboard.js';
import notifications from './notifications.js';
import library from './library.js';
import friends from './friends.js';
import profile from './profile.js';
import trips from './trips/index.js';
import recipes from './recipes.js';
import garage from './garage.js';
import supermarkets from './supermarkets.js';
import shopping from './shopping/index.js';
import grupos from './grupos.js';
import finances from './finances.js';
import investimentos from './investimentos/index.js';
import meals from './meals.js';
import farmacia from './farmacia/index.js';
import tasks from './tasks.js';
import juntos from './juntos/index.js';
import calendario from './calendario/index.js';
import despensa from './despensa/index.js';
import docsCasa from './docs-casa.js';

export const MODULES = [
  dashboard,
  tasks,
  notifications,
  library,
  friends,
  profile,
  trips,
  recipes,
  garage,
  supermarkets,
  shopping,
  grupos,
  finances,
  investimentos,
  meals,
  farmacia,
  juntos,
  calendario,
  despensa,
  docsCasa,
];
