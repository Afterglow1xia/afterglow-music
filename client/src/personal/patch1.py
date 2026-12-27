
p='uiConfigStore.tsx'
s=open(p).read()
def rep(a,b):
    global s
    assert a in s, a
    s=s.replace(a,b,1)
rep("""  modules: ModuleItem[];
}
""","""  modules: ModuleItem[];
  /** 封面炼金术：调色人格 */
  alchemyPersonality: AlchemyPersonality;
  /** 随曲自动变色 */
  coverAutoColor: boolean;
  /** 词境工坊：歌词排版 */
  lyricLayout: LyricLayout;
}

export type AlchemyPersonality = 'darkroom' | 'morandi' | 'cyber' | 'paper';
export type LyricLayout = 'cinema' | 'magazine' | 'vertical' | 'depth3d';

export const LYRIC_LAYOUT_OPTIONS: { id: LyricLayout; label: string; desc: string }[] = [
  { id: 'cinema', label: '宽银幕居中', desc: '经典居中聚焦' },
  { id: 'magazine', label: '杂志左对齐', desc: '大字号左对齐，扫读更轻松' },
  { id: 'vertical', label: '竖排诗笺', desc: '中日文竖排，从右向左展开' },
  { id: 'depth3d', label: '3D 景深柔焦', desc: '远处歌词柔焦虚化，当前行清晰浮起' },
];
""")
rep("""  modules: makeModules([]),
};
""","""  modules: makeModules([]),
  alchemyPersonality: 'darkroom',
  coverAutoColor: false,
  lyricLayout: 'cinema',
};
""")
rep("""    modules: sanitizeModules(obj.modules),
  };
}""","""    modules: sanitizeModules(obj.modules),
    alchemyPersonality:
      obj.alchemyPersonality === 'morandi' || obj.alchemyPersonality === 'cyber' || obj.alchemyPersonality === 'paper' || obj.alchemyPersonality === 'darkroom'
        ? obj.alchemyPersonality
        : 'darkroom',
    coverAutoColor: obj.coverAutoColor === true,
    lyricLayout:
      obj.lyricLayout === 'magazine' || obj.lyricLayout === 'vertical' || obj.lyricLayout === 'depth3d' || obj.lyricLayout === 'cinema'
        ? obj.lyricLayout
        : 'cinema',
  };
}""")
open(p,'w').write(s)
print("ok")
