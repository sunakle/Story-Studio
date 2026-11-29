// Hand-laid map cells and object placements. Tile numbers refer to the bundled Kenney atlas.
const buildings = [
  {id:'queue',name:['Диспетчерская','Dispatch'],x:3,y:16,w:7,h:5,door:6,roof:'clay'},
  {id:'browser',name:['Библиотека','Library'],x:3,y:2,w:6,h:5,door:6,roof:'slate'},
  {id:'analysis',name:['Фотомастерская','Photo studio'],x:17,y:1,w:6,h:5,door:20,roof:'clay'},
  {id:'review',name:['Бюро проверки','Review office'],x:28,y:3,w:7,h:5,door:31,roof:'slate'},
  {id:'archive',name:['Архив','Archive'],x:26,y:16,w:7,h:5,door:29,roof:'stone'}
];

const tile = (id,blocked=false)=>({tile:id,blocked});
function grid(w,h,value){return Array.from({length:h},()=>Array(w).fill(value));}
function pack(id,name,ground,props,doors,tiles,extra={}){
  return {id,name,ground:ground.map(row=>row.join('')),tiles,props,doors,...extra};
}

// The middle nine cells in each atlas set are the NW / N / NE, W / centre / E and SW / S / SE edges.
const roadTiles=[12,13,14,24,25,26,36,37,38];
const waterTiles=[265,266,267,268,264,269,270,271,272];
function edgeIndex(grid,x,y,kinds) {
  const matches=(cx,cy)=>cy<0 || cy>=grid.length || kinds.includes(grid[cy][cx]);
  const row=!matches(x,y-1)?0:!matches(x,y+1)?2:1;
  const col=!matches(x-1,y)?0:!matches(x+1,y)?2:1;
  return row*3+col;
}

const personalProps={
  planter:{atlas:'interior',rect:[167,713,18,31],tile:28,w:1.25,h:2},
  boxwood:{atlas:'interior',rect:[193,722,14,23],tile:5,w:1,h:1.5},
  palm:{atlas:'interior',rect:[213,704,23,31],tile:28,w:1.5,h:2},
  bench:{atlas:'interior',rect:[65,497,30,14],tile:45,w:2,h:.93},
  flowerbed:{atlas:'furniture',rect:[438,403,20,28],tile:5,w:1.25,h:1.75},
  redFlowers:{atlas:'furniture',rect:[436,355,9,13],tile:29,w:.7,h:1},
  whiteFlowers:{atlas:'furniture',rect:[436,338,9,14],tile:2,w:.7,h:1},
  fern:{atlas:'furniture',rect:[449,309,15,27],tile:28,w:1,h:1.7},
  books:{atlas:'furniture',rect:[178,58,28,38],tile:207,w:2,h:2.25},
  monitor:{atlas:'furniture',rect:[372,375,24,19],tile:187,w:1.45,h:1.15}
};
function prop(x,y,id,blocked=true){return {x,y,tile:id,blocked};}
function placed(kind,x,y){return {x,y,...personalProps[kind],blocked:true};}

function plantKitchenGarden(ground,tiles,props) {
  // The growing row in the pumpkin atlas runs from first leaves to mature fruit.
  // Keep a gap in the fence on the eastern side for the path from dispatch.
  for(let y=13;y<15;y++)for(let x=4;x<8;x++)ground[y][x]='c';
  tiles.c={tile:0,blocked:true};
  for(const y of [13,14.05])for(const x of [3.75,5.87]){
    props.push({x,y,w:2.12,h:1.05,atlas:'soil',rect:[1254,102,276,276],tile:25,blocked:false,zBias:-2});
  }
  for(const [column,stage] of [2,3,4,5].entries()){
    props.push({x:3.96+column*1.04,y:13.04,w:.86,h:.86,atlas:'pumpkins',
      rect:[stage*16,16,16,16],tile:stage<3?5:stage===3?2:29,blocked:false});
  }
  for(const [column,kind] of ['fern','redFlowers','whiteFlowers','fern'].entries()){
    const crop=personalProps[kind];
    props.push({...crop,x:3.97+column*1.04,y:14.76-crop.h,blocked:false,zBias:.4});
  }
  props.push(prop(3,13,68),prop(3,14,56),prop(3,15,68),prop(4,15,45),prop(5,15,45),prop(6,15,45),prop(7,15,46));
}
// Each optional façade uses intact wall boards, glazing and doors from the owner's atlases.
// A wall tile retains its bundled equivalent; façade ornaments appear only with their atlas.
const shopFronts={
  queue:   {wall:176,window:[115,391,25,20],door:[113,139,14,21]},
  browser: {wall:208,window:[147,391,25,20],door:[176,387,32,28]},
  analysis:{wall:144,window:[114,457,28,21],door:[113,139,14,21]},
  review:  {wall:112,window:[115,391,25,20],door:[176,387,32,28]},
  archive: {wall:272,window:[147,391,25,20],door:[176,387,32,28]}
};
function dressFront(b,props) {
  const front=shopFronts[b.id],bottom=b.y+b.h;
  function mount(atlas,rect,x,foot,w,h=w*rect[3]/rect[2]){
    props.push({x,y:foot-h,w,h,rect,atlas,atlasOnly:true,blocked:false,zBias:bottom-foot+.25});
  }
  // Glazing sits between the eaves and the sill, with the entry aligned to its walkable cell.
  const wide=front.door[2]>16;
  const doorWidth=wide?1.72:.96,doorX=b.door+.5-doorWidth/2;
  const ledge=bottom-.43;
  mount('interior',front.window,(b.x+.8+doorX)/2-.64,ledge,1.28);
  mount('interior',front.window,(doorX+doorWidth+b.x+b.w)/2-.61,ledge,1.22);
  mount('interior',front.door,doorX,bottom,doorWidth);
  if(b.id==='queue')mount('interior',[210,647,28,23],b.x+.06,bottom-.64,.84);
  if(b.id==='browser')mount('furniture',[339,371,10,9],b.x+.12,bottom-.9,.67);
  if(b.id==='analysis')mount('interior',[6,394,21,14],b.x+.05,bottom-.73,.84);
  if(b.id==='review')mount('furniture',[436,355,9,13],b.x+1.33,bottom,.57);
}
function paintHouse(b,ground,props) {
  const stone=b.roof==='stone',slate=b.roof==='slate',roof=slate?48:52;
  const bottom=b.y+b.h-1;
  for(let row=0;row<b.h;row++)for(let col=0;col<b.w;col++){
    const left=col===0,right=col===b.w-1,edge=left?0:right?2:1;
    const x=b.x+col,y=b.y+row;
    const wing=b.id==='queue'?col<2:b.id==='browser' || b.id==='analysis'?col>=b.w-2:false;
    const roofRow=row-(wing?1:0);
    let id;
    if(stone){
      const tower=left || right;
      if(!tower && row===0)continue;
      if(tower)id=row===0?102:row===b.h-1?120+(right?2:0):126;
      else if(row===1)id=96+(col===1?0:col===b.w-2?2:1);
      else if(row===b.h-2 && (x===b.door || x===b.door+1))id=x===b.door?113:114;
      else if(row===b.h-1 && (x===b.door || x===b.door+1))id=x===b.door?123:124;
      else id=row===2 && (col===1 || col===b.w-2)?125:126;
    }else{
      if(roofRow<0)continue;
      if(roofRow===0)id=col===2?roof+3:roof+edge;
      else if(row<=2)id=x===b.door && row===2?(slate?63:67):roof+12+edge;
      else{
        const stoneWall=b.id==='queue' || b.id==='analysis';
        const wall=stoneWall?76:72;
        if(row===b.h-1 && x===b.door)id=stoneWall?89:85;
        else if(row===b.h-2 && (col===1 || col===b.w-2))id=stoneWall?88:84;
        else id=left?wall:right?wall+3:wall+1;
      }
    }
    const entry=x===b.door && y===bottom;
    ground[y][x]=entry?'p':'g';
    const shell=prop(x,y,id,!entry);
    if(row>=b.h-2 && (!stone || (!left && !right))){
      // Sample one continuous two-cell wall strip; keep the painted skirting only along the bottom.
      const topHalf=row===b.h-2, strip=shopFronts[b.id].wall;
      shell.atlas='room';
      shell.rect=[8+16*(col%2),strip+(topHalf?5:18),16,topHalf?13:14];
      if(b.id==='browser' || b.id==='queue'){
        props.push({...shell,blocked:false,atlas:'wood',atlasOnly:true,
          rect:[240+16*(col%3),topHalf?15:31,16,16],zBias:.1});
      }
    }
    props.push(shell);
  }
  dressFront(b,props);
}

function createDistrict() {
  const road=id=>({tile:id,preferred:true});
  const w=38,h=26,land=grid(w,h,'g'),props=[],tiles={g:tile(0),v:tile(1),f:tile(2),p:road(25),
    u:{...road(180),atlas:'interior',rect:[66,498,11,8]},S:road(43)};
  const banks=[[10,13],[10,13],[10,13],[10,13],[10,14],[11,14],[11,14],[11,15],[12,15],[12,15],[12,15],[12,15],[12,15],[12,15],[12,15],[11,15],[11,14],[11,14],[11,14],[12,14],[12,15],[12,15],[12,15],[12,15],[12,15],[12,15]];
  for(let y=0;y<h;y++)for(let x=banks[y][0];x<=banks[y][1];x++)land[y][x]='~';
  const pave=(x,y)=>{land[y][x]=land[y][x]==='~'?'u':'p';};
  // The two crossings join both sides of the river; a side lane connects the plaza to the southern quay.
  for(const y of [11,12,22,23])for(let x=2;x<=35;x++)pave(x,y);
  for(const b of buildings){
    const front=b.y+b.h-1,dest=front<11?12:23;
    for(let y=front;y<=dest;y++)for(const x of [b.door,b.door+1])pave(x,y);
  }
  for(let y=10;y<=23;y++)for(const x of [19,20])pave(x,y);
  const plaza=[[19,21],[18,22],[17,23],[17,23],[18,22],[19,21]];
  plaza.forEach(([left,right],i)=>{
    for(let x=left;x<=right;x++)land[9+i][x]='S';
  });
  for(const y of [10,13,21,24]){
    for(let x=12;x<=15;x++)props.push(prop(x,y,x===12?44:x===15?46:45));
  }
  // Tree shade follows the banks and lawns. These are texture variants of ordinary
  // grass, so they never change the walking surface, bridge, or doorway underneath.
  const glades=[
    {top:0,rows:[[0,4],[0,4],[0,3],[0,2],[0,2]]},
    {top:4,rows:[[23,26],[23,27],[24,27],[23,27],[23,26]]},
    {top:13,rows:[[29,35],[27,36],[26,37],[26,37],[27,37],[29,37],[31,36]]},
    {top:16,rows:[[0,1],[0,2],[0,3],[0,3],[0,3],[0,2]]},
    {top:24,rows:[[15,20],[15,20]]}
  ];
  for(const {top,rows} of glades)rows.forEach(([left,right],i)=>{
    for(let x=left;x<=right;x++)if(land[top+i][x]==='g')land[top+i][x]='h';
  });
  for(const [left,top,width,height] of [[15,16,4,4],[28,0,6,3]]){
    for(let y=top;y<top+height;y++)for(let x=left;x<left+width;x++){
      if(land[y][x]==='g')land[y][x]='t';
    }
  }
  const roadChar='ABCDEFGHI',waterChar='012345678';
  const shadeChar='JKLMNOPQR',terraceChar='jklmnoqrs',plazaChar='TUVWXYZ!@';
  for(let i=0;i<9;i++){
    tiles[shadeChar[i]]={tile:0,outdoorTile:216+i};
    tiles[terraceChar[i]]={tile:0,outdoorTile:196+i};
    tiles[plazaChar[i]]={tile:43,outdoorTile:roadTiles[i],preferred:true};
  }
  roadTiles.forEach((id,i)=>{tiles[roadChar[i]]=road(id);});
  waterTiles.forEach((id,i)=>{tiles[waterChar[i]]=tile(id,true);});
  const ground=land.map((row,y)=>row.map((v,x)=>{
    if(v==='p' || v==='S')return (v==='p'?roadChar:plazaChar)[edgeIndex(land,x,y,'pSu')];
    if(v==='~')return waterChar[edgeIndex(land,x,y,'~u')];
    if(v==='h')return shadeChar[edgeIndex(land,x,y,'h')];
    if(v==='t')return terraceChar[edgeIndex(land,x,y,'t')];
    return v;
  }));
  // Large tree canopies use matching corners from the original atlas.
  function oak(x,y,autumn=false){
    for(let dy=0;dy<3;dy++)for(let dx=0;dx<3;dx++){
      if(y+dy>=h || x+dx>=w)continue;
      const part=prop(x+dx,y+dy,6+dx+dy*12);
      if(autumn)part.outdoorTile=230+dy*3+dx;
      props.push(part);
    }
  }
  for(const [x,y,autumn] of [[0,0],[1,5,true],[0,8],[6,0],[15,0],[24,0,true],[26,5],[34,0],[35,5],[0,14],[8,13],[22,15,true],[34,17],[34,24,true],[2,24],[16,24]])oak(x,y,autumn);
  for(const [x,y,id] of [[2,2,28],[1,3,4],[8,8,5],[9,1,28],[16,8,5],[25,3,4],[27,1,28],[36,7,5],[36,10,28],[35,14,4],[34,15,5],[36,21,28],[1,18,4],[1,21,5],[22,21,5],[23,23,28],[18,18,4],[24,19,28],[10,24,4],[8,24,5],[18,0,5],[37,2,28],[2,9,5],[25,14,5]])props.push(prop(x,y,id));
  for(const [x,y] of [[2,7],[4,8],[8,9],[3,13],[4,14],[25,9],[25,13],[28,10],[32,10],[16,7],[22,7],[24,22],[25,23],[34,19],[1,16],[10,16],[18,15],[5,24],[8,21],[10,2],[36,4]])if(ground[y][x]==='g')ground[y][x]='f';
  for(const [x,y] of [[2,1],[2,8],[5,9],[7,10],[9,14],[10,8],[15,4],[16,15],[16,19],[17,7],[17,23],[21,17],[23,7],[24,8],[27,10],[29,14],[32,21],[33,14],[35,13],[1,19],[2,15],[5,21],[6,24],[9,25],[31,23],[37,11],[34,8],[27,21]])if(ground[y][x]==='g')ground[y][x]='v';
  for(const [x,y,kind] of [[3,7,'planter'],[8,7,'boxwood'],[18,7,'bench'],[17,15,'planter'],[23,14,'boxwood'],[33,8,'planter'],[3,21,'boxwood'],[23,9,'bench'],[32,21,'planter']])props.push(placed(kind,x,y));
  for(const [x,y,kind] of [[18,5,'flowerbed'],[22,5,'flowerbed'],[28,8,'whiteFlowers'],[29,8,'whiteFlowers'],[34,8,'redFlowers'],[4,7,'redFlowers'],[7,7,'whiteFlowers'],[26,20,'fern'],[32,14,'flowerbed'],[24,13,'fern'],[8,21,'redFlowers'],[9,21,'redFlowers']])props.push(placed(kind,x,y));
  props.push(prop(20,10,104),prop(18,12,83));
  for(const [x,y] of [[9,8],[15,16],[25,8],[33,14],[9,19]])props.push({...prop(x,y,4),outdoorTile:239});
  plantKitchenGarden(ground,tiles,props);
  for(const b of buildings)paintHouse(b,ground,props);
  const doors=buildings.map(b=>({x:b.door,y:b.y+b.h-1,to:b.id,arrival:[7,8],hit:{x:b.x,y:b.y,w:b.w,h:b.h}}));
  return pack('district',['Мастерские у реки','Riverside workshops'],ground,props,doors,tiles);
}

// General furnishing sizes use the original 16px room grid. Layout coordinates below
// refer to the left edge and the last occupied row at the feet of each object.
const inside=(rect,tile,depth=1,atlas='interior')=>({rect,tile,depth,atlas});
const pp=(rect,tile,depth=1)=>inside(rect,tile,depth,'furniture');
const decor={
  table:inside([13,161,38,37],204,2), paleTable:inside([93,161,38,37],204,2),
  loungeTable:inside([117,216,38,21],204), armchair:inside([32,340,16,28],200),
  visitorChair:inside([35,609,13,22],199), stool:inside([97,209,14,14],205),
  couch:inside([128,288,48,26],202), openBook:inside([82,583,28,25],207),
  bookRow:inside([160,1094,64,34],207), singleShelf:pp([178,58,28,38],207),
  drawers:inside([31,252,33,30],197), lowShelf:inside([32,296,32,32],195),
  paperDesk:inside([48,576,32,24],204), globe:inside([209,577,13,21],206),
  bulletin:inside([210,647,28,23],83,0), swatches:inside([208,616,31,21],193,0),
  landscape:inside([6,330,21,14],84,0), mapPrint:inside([160,1065,32,19],84,0),
  picture:pp([272,308,16,24],84,0), rug:inside([114,244,60,40],182,0),
  workstation:pp([20,342,40,26],204), chairRed:pp([258,353,12,14],205),
  chairCream:pp([274,353,12,14],205), screen:pp([372,375,24,19],187,0),
  phone:pp([352,388,16,9],197,0), books:pp([339,371,10,9],195,0),
  fern:pp([449,309,15,27],28), planter:inside([167,713,18,31],28),
  flowers:pp([438,403,20,28],5)
};

// Work points are the three free cells next to the station. All doors face the
// same visitor entrance, with narrow aisles and side alcoves specific to each room.
const interiors={
  queue:{
    size:[17,11],floor:180,wall:72,border:73,desk:[[8,4],[9,4],[10,4]],
    walls:[[1,5,4,5],[11,1,11,3]],
    items:[
      ['drawers',1,2],['paperDesk',4,2],['landscape',5,0],['phone',8.5,2.08],
      ['workstation',7.7,3],['workstation',10.1,3],['singleShelf',14,2],
      ['couch',1,8],['loungeTable',4,8],['visitorChair',5,6],['fern',1,6],
      ['rug',11,8],['couch',12,6],['flowers',15,7],['picture',12,0.55],
    ]
  },
  browser:{
    size:[19,12],floor:174,wall:172,border:146,desk:[[7,4],[8,4],[9,4]],
    walls:[[6,1,6,2],[12,1,12,3],[12,8,12,10]],
    items:[
      ['bookRow',1,2],['bookRow',13,2],['bookRow',1,5],['bookRow',13,5],
      ['bookRow',1,8],['bookRow',13,8],['openBook',7,3],['openBook',10,3],
      ['rug',7,8],['paperDesk',8,6],['visitorChair',10,7],['globe',11,2],['fern',1,10],['planter',16,10],
      ['mapPrint',8,1],['singleShelf',14,10],
    ]
  },
  analysis:{
    size:[18,11],floor:181,wall:137,border:147,desk:[[6,5],[7,5],[8,5]],
    walls:[[11,1,11,4],[12,6,16,6],[3,7,3,9]],
    items:[
      ['picture',2,1],['landscape',4,1],['swatches',7,1],['landscape',14,1],
      ['workstation',2,3],['screen',2.45,2.42],['paperDesk',6,4],['workstation',8,4],['screen',8.5,3.42],
      ['chairCream',4,4],['stool',9,6],['drawers',13,3],['lowShelf',15,4],
      ['table',12,9],['picture',14,7],['fern',15,9],['singleShelf',1,9],['paperDesk',4,8],
    ]
  },
  review:{
    size:[18,12],floor:183,wall:160,border:146,desk:[[7,6],[8,6],[9,6]],
    walls:[[3,1,3,3],[12,1,12,3],[12,8,12,10]],
    items:[
      ['bulletin',7,1],['swatches',10,1],['fern',1,2],['drawers',14,2],
      ['rug',5.6,6],['chairRed',6,3],['chairRed',8,3],['chairRed',10,3],
      ['paleTable',5.5,5],['paleTable',7.85,5],['books',7,4.45],['phone',9,4.45],
      ['chairCream',5,6],['chairCream',11,6],['couch',1,8],['loungeTable',3.8,9],
      ['openBook',13,8],['singleShelf',15,9],['flowers',1,10],
    ]
  },
  archive:{
    size:[19,12],floor:132,wall:172,border:146,desk:[[7,5],[8,5],[9,5]],
    walls:[[5,1,5,2],[13,1,13,2],[5,9,5,10]],
    items:[
      ['drawers',7,2],['drawers',10,2],['singleShelf',1,2],['singleShelf',3,2],['bookRow',14,2],
      ['bookRow',1,5],['bookRow',14,5],['bookRow',1,8],['bookRow',14,8],
      ['workstation',7,4],['books',7.6,3.45],['openBook',10,4],['visitorChair',11,6],
      ['lowShelf',10,9],['drawers',13,10],['planter',1,10],['picture',11,0.55],
    ]
  }
};

function createRoom(b) {
  const room=interiors[b.id],[width,height]=room.size,ground=grid(width,height,'f'),props=[];
  const tiles={f:{tile:room.floor,skin:'floor'},w:{tile:room.wall,skin:'wall',blocked:true},
    s:{tile:room.border,skin:'wall',blocked:true},X:{tile:room.floor,skin:'floor',blocked:true},d:tile(85)};
  for(let x=0;x<width;x++){ground[0][x]='w';ground[height-1][x]='s';}
  for(let y=1;y<height-1;y++){ground[y][0]='s';ground[y][width-1]='s';}
  ground[height-1][7]='d';
  for(const [left,top,right,bottom] of room.walls){
    for(let y=top;y<=bottom;y++)for(let x=left;x<=right;x++)ground[y][x]='w';
  }
  for(const [kind,x,y] of room.items){
    const {atlas,rect,tile,depth}=decor[kind],w=rect[2]/16,h=rect[3]/16;
    const tabletop=kind==='screen' || kind==='phone' || kind==='books';
    props.push({x,y,w,h,offsetY:h-1,atlas,rect,tile,blocked:false,zBias:tabletop?1.05:kind==='rug'?-4:0});
    // The base takes floor space. Hanging pictures, rugs and tabletop objects let agents pass below.
    if(!depth)continue;
    const left=Math.floor(x+.18),right=Math.max(left,Math.ceil(x+w-.18)-1);
    for(let row=Math.floor(y)-depth+1;row<=Math.floor(y);row++){
      for(let col=left;col<=right;col++)if(ground[row]?.[col]==='f')ground[row][col]='X';
    }
  }
  // Room Builder floors are authored as 3 × 2 tile patterns; repeating a single cell cuts their seams.
  const floorTop={queue:208,browser:176,analysis:144,review:112,archive:80}[b.id];
  const paths='012345', reserved='ABCDEF';
  for(let i=0;i<6;i++){
    const pattern={tile:room.floor,atlas:'room',rect:[176+(i%3)*16,floorTop+Math.floor(i/3)*16,16,16]};
    tiles[paths[i]]=pattern;
    tiles[reserved[i]]={...pattern,blocked:true};
    if(b.id==='archive'){
      const boards={tile:180,atlas:'wood',rect:[240+(i%3)*16,80+Math.floor(i/3)*16,16,16]};
      tiles['ghijkl'[i]]=boards;
      tiles['GHIJKL'[i]]={...boards,blocked:true};
    }
  }
  for(let y=1;y<height-1;y++)for(let x=1;x<width-1;x++){
    const cell=ground[y][x],variant=(y%2)*3+x%3;
    const readingPlatform=b.id==='archive' && x>=6 && x<=12 && y<=6;
    if(cell==='f')ground[y][x]=(readingPlatform?'ghijkl':paths)[variant];
    if(cell==='X')ground[y][x]=(readingPlatform?'GHIJKL':reserved)[variant];
  }
  return pack(b.id,b.name,ground,props,[{x:7,y:height-1,to:'district',arrival:[b.door,b.y+b.h]}],tiles,{
    desks:Object.fromEntries(['collector','reviewer','verifier'].map((role,i)=>[role,room.desk[i]]))
  });
}

export const officeLevels=Object.fromEntries([createDistrict(),...buildings.map(createRoom)].map(level=>[level.id,level]));
