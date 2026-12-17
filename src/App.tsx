import { useEffect, useRef, useState } from 'react'
import { Activity, ArrowDownToLine, Camera, Check, ChevronDown, CircleAlert, Copy, ExternalLink, Eye, MonitorUp, RotateCcw, ScanLine, Sparkles, Square, Swords, Trash2, X } from 'lucide-react'
import { Chess, type Color, type PieceSymbol, type Square as ChessSquare } from 'chess.js'
import './App.css'

type EngineState = 'loading' | 'ready' | 'analyzing' | 'stopping' | 'error'
type Recommendation = { uci: string; san: string }

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const GLYPHS: Record<string, string> = {
  wK: '♔', wQ: '♕', wR: '♖', wB: '♗', wN: '♘', wP: '♙',
  bK: '♚', bQ: '♛', bR: '♜', bB: '♝', bN: '♞', bP: '♟',
}
const NAMES: Record<PieceSymbol, string> = { k: 'King', q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight', p: 'Pawn' }
const PALETTE = ['wK', 'wQ', 'wR', 'wB', 'wN', 'wP', 'bK', 'bQ', 'bR', 'bB', 'bN', 'bP']

function boardFen(board: ReturnType<Chess['board']>, turn: Color) {
  const rows = board.map((rank) => {
    let text = ''
    let empty = 0
    for (const piece of rank) {
      if (!piece) empty += 1
      else {
        if (empty) text += empty
        empty = 0
        text += piece.color === 'w' ? piece.type.toUpperCase() : piece.type
      }
    }
    if (empty) text += empty
    return text
  })
  return `${rows.join('/')} ${turn} - - 0 1`
}

function pvToSan(fen: string, pv: string) {
  const position = new Chess(fen)
  return pv.trim().split(/\s+/).slice(0, 6).flatMap((uci) => {
    try {
      return [position.move({ from: uci.slice(0, 2) as ChessSquare, to: uci.slice(2, 4) as ChessSquare, promotion: uci[4] as PieceSymbol | undefined }).san]
    } catch { return [] }
  })
}

function App() {
  const [game, setGame] = useState(() => new Chess())
  const [positionVersion, setPositionVersion] = useState(0)
  const [blackPerspective, setBlackPerspective] = useState(false)
  const [selected, setSelected] = useState<ChessSquare | null>(null)
  const [editing, setEditing] = useState(false)
  const [paletteChoice, setPaletteChoice] = useState('wP')
  const [fenInput, setFenInput] = useState(START_FEN)
  const [fenError, setFenError] = useState('')
  const [engineState, setEngineState] = useState<EngineState>('loading')
  const [depth, setDepth] = useState(16)
  const [completedDepth, setCompletedDepth] = useState(0)
  const [evaluation, setEvaluation] = useState<string | null>(null)
  const [evaluationScore, setEvaluationScore] = useState(0)
  const [bestMove, setBestMove] = useState<Recommendation | null>(null)
  const [pv, setPv] = useState<string[]>([])
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [capture, setCapture] = useState<string | null>(null)
  const [screenError, setScreenError] = useState('')
  const [copied, setCopied] = useState(false)
  const videoRef = useRef<HTMLVideoElement>(null)
  const workerRef = useRef<Worker | null>(null)
  const analysisFenRef = useRef(START_FEN)
  const analysisActiveRef = useRef(false)

  useEffect(() => {
    const worker = new Worker(`${import.meta.env.BASE_URL}engine/stockfish-19-lite-single.js`)
    workerRef.current = worker
    worker.onmessage = (event: MessageEvent<string>) => {
      const line = String(event.data)
      if (line.includes('uciok')) worker.postMessage('isready')
      if (line.includes('readyok')) setEngineState('ready')
      if (line.startsWith('info ') && !analysisActiveRef.current) return
      if (line.startsWith('info ')) {
        const foundDepth = line.match(/\bdepth (\d+)/)?.[1]
        const score = line.match(/\bscore (cp|mate) (-?\d+)/)
        const linePv = line.match(/\bpv (.+)$/)?.[1]
        if (foundDepth) setCompletedDepth(Number(foundDepth))
        if (score) {
          const rawValue = Number(score[2])
          const value = rawValue * (analysisFenRef.current.split(' ')[1] === 'w' ? 1 : -1)
          setEvaluation(score[1] === 'mate' ? `${value < 0 ? '-' : ''}M${Math.abs(value)}` : `${value > 0 ? '+' : ''}${(value / 100).toFixed(2)}`)
          setEvaluationScore(score[1] === 'mate' ? (value < 0 ? -10 : 10) : value / 100)
        }
        if (linePv) setPv(pvToSan(analysisFenRef.current, linePv))
      }
      if (line.startsWith('bestmove ')) {
        const uci = line.match(/^bestmove (\S+)/)?.[1]
        const useResult = analysisActiveRef.current
        analysisActiveRef.current = false
        if (useResult && uci && uci !== '(none)') {
          try {
            const position = new Chess(analysisFenRef.current)
            const move = position.move({ from: uci.slice(0, 2) as ChessSquare, to: uci.slice(2, 4) as ChessSquare, promotion: uci[4] as PieceSymbol | undefined })
            setBestMove({ uci, san: move.san })
          } catch { setBestMove(null) }
        }
        setEngineState('ready')
      }
    }
    worker.onerror = () => setEngineState('error')
    worker.postMessage('uci')
    return () => { worker.terminate(); workerRef.current = null }
  }, [])

  useEffect(() => {
    if (!stream || !videoRef.current) return
    videoRef.current.srcObject = stream
    void videoRef.current.play().catch(() => undefined)
  }, [stream])

  useEffect(() => () => stream?.getTracks().forEach((track) => track.stop()), [stream])

  const syncPosition = (next: Chess) => {
    if (analysisActiveRef.current) {
      analysisActiveRef.current = false
      setEngineState('stopping')
      workerRef.current?.postMessage('stop')
    }
    setGame(next)
    setFenInput(next.fen())
    setPositionVersion((value) => value + 1)
    setSelected(null)
    setBestMove(null)
    setPv([])
    setEvaluation(null)
    setEvaluationScore(0)
    setCompletedDepth(0)
    setFenError('')
  }

  const onSquareClick = (square: ChessSquare) => {
    if (editing) {
      const next = new Chess(game.fen())
      if (paletteChoice === 'clear') next.remove(square)
      else next.put({ color: paletteChoice[0] as Color, type: paletteChoice[1].toLowerCase() as PieceSymbol }, square)
      syncPosition(new Chess(boardFen(next.board(), game.turn())))
      return
    }
    const piece = game.get(square)
    if (selected && selected !== square) {
      try {
        const next = new Chess(game.fen())
        next.move({ from: selected, to: square, promotion: 'q' })
        syncPosition(next)
        return
      } catch {
        if (!piece || piece.color !== game.turn()) { setSelected(null); return }
      }
    }
    setSelected(piece?.color === game.turn() ? square : null)
  }

  const loadFen = () => {
    try { syncPosition(new Chess(fenInput.trim())); setEditing(false) }
    catch { setFenError('That FEN is not valid. Check the board, side to move, and castling fields.') }
  }

  const analyze = () => {
    const worker = workerRef.current
    if (!worker || engineState !== 'ready') return
    const fen = game.fen()
    analysisFenRef.current = fen
    setBestMove(null); setPv([]); setEvaluation(null); setCompletedDepth(0)
    setEngineState('analyzing')
    analysisActiveRef.current = true
    worker.postMessage('ucinewgame')
    worker.postMessage(`position fen ${fen}`)
    worker.postMessage(`go depth ${depth}`)
  }

  const stopAnalysis = () => {
    analysisActiveRef.current = false
    setEngineState('stopping')
    workerRef.current?.postMessage('stop')
  }

  const shareScreen = async () => {
    setScreenError('')
    try {
      const nextStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })
      nextStream.getVideoTracks()[0]?.addEventListener('ended', () => { setStream(null); setCapture(null) }, { once: true })
      setStream(nextStream); setCapture(null)
    } catch (error) {
      if (error instanceof Error && error.name !== 'NotAllowedError') setScreenError('Screen sharing is not available in this browser.')
    }
  }

  const captureFrame = () => {
    const video = videoRef.current
    if (!video?.videoWidth || !video.videoHeight) return
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth; canvas.height = video.videoHeight
    canvas.getContext('2d')?.drawImage(video, 0, 0)
    setCapture(canvas.toDataURL('image/jpeg', 0.88))
  }

  const stopSharing = () => { stream?.getTracks().forEach((track) => track.stop()); setStream(null); setCapture(null) }
  const copyFen = async () => { await navigator.clipboard.writeText(game.fen()); setCopied(true); window.setTimeout(() => setCopied(false), 1500) }
  const playBestMove = () => {
    if (!bestMove) return
    const next = new Chess(game.fen())
    next.move({ from: bestMove.uci.slice(0, 2) as ChessSquare, to: bestMove.uci.slice(2, 4) as ChessSquare, promotion: bestMove.uci[4] as PieceSymbol | undefined })
    syncPosition(next)
  }

  const board = game.board()
  const moves = game.history({ verbose: true })
  const visibleMoves = moves.slice(-8)
  const whitePercent = Math.max(2, Math.min(98, 50 + 50 * Math.tanh(evaluationScore / 4)))

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="#home" aria-label="Quiet Square home"><span className="brand-mark"><Swords size={19} /></span><span>quiet<span className="brand-light">square</span></span></a>
        <div className="topbar-meta"><span className="privacy-tag"><span className="privacy-dot" /> LOCAL ANALYSIS</span><span className="engine-version">STOCKFISH 19</span></div>
      </header>
      <section className="intro" id="home"><div><p className="eyebrow">YOUR PRIVATE STUDY BOARD</p><h1>Find the move <em>behind</em> the moment.</h1></div><p className="intro-note">Review a position, explore the engine line, and learn what makes the idea work.</p></section>
      <section className="workspace" aria-label="Chess analysis workspace">
        <section className="panel screen-panel" aria-labelledby="screen-heading">
          <div className="panel-heading"><div className="step-number">01</div><div><p className="panel-kicker">POSITION SOURCE</p><h2 id="screen-heading">Your screen</h2></div><Eye className="heading-icon" size={18} /></div>
          <div className={`screen-preview ${stream ? 'is-sharing' : ''}`}>
            <video ref={videoRef} className={capture ? 'video-source is-muted' : 'video-source'} muted playsInline />
            {capture ? <img className="captured-frame" src={capture} alt="Captured screen for reference" /> : !stream ? <div className="screen-placeholder"><div className="monitor-icon"><MonitorUp size={27} /></div><p>Share a window or screen</p><span>Your capture stays in this browser.</span></div> : null}
            {stream && <span className="live-indicator"><span /> LIVE</span>}
          </div>
          <div className="screen-actions">{!stream ? <button className="button button-dark button-wide" type="button" onClick={shareScreen}><MonitorUp size={16} /> Share screen</button> : <><button className="button button-quiet" type="button" onClick={captureFrame}><Camera size={16} /> Capture frame</button><button className="icon-button" type="button" title="Stop sharing" aria-label="Stop screen sharing" onClick={stopSharing}><X size={16} /></button></>}</div>
          {screenError && <p className="inline-error"><CircleAlert size={14} /> {screenError}</p>}
          <div className="screen-note"><ScanLine size={15} /><span>Use the screen as a reference, then set the position with FEN or the board editor.</span></div>
          <label className="fen-label" htmlFor="fen-input">POSITION FEN</label>
          <div className="fen-row"><input id="fen-input" value={fenInput} onChange={(event) => setFenInput(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && loadFen()} spellCheck={false} aria-label="Chess position FEN" /><button type="button" className="icon-button fen-load" onClick={loadFen} title="Load FEN" aria-label="Load FEN"><ArrowDownToLine size={16} /></button></div>
          {fenError && <p className="inline-error">{fenError}</p>}
          <div className="fen-footer"><span>FEN stays on this device</span><button className="text-button" type="button" onClick={copyFen}>{copied ? <Check size={13} /> : <Copy size={13} />}{copied ? 'Copied' : 'Copy FEN'}</button></div>
        </section>

        <section className="panel board-panel" aria-labelledby="board-heading">
          <div className="panel-heading board-heading"><div className="step-number">02</div><div><p className="panel-kicker">THE POSITION</p><h2 id="board-heading">Study board</h2></div><div className={`turn-pill ${game.turn() === 'w' ? 'white-turn' : 'black-turn'}`}><span /> {game.turn() === 'w' ? 'White' : 'Black'} to move</div></div>
          <div className="board-with-evaluation">
            <div className="evaluation-column" aria-label={`Position evaluation ${evaluation ?? '0.00'}`}>
              <div className="evaluation-track" title={`White advantage: ${evaluation ?? '0.00'}`}>
                <div className="evaluation-black" style={{ height: `${100 - whitePercent}%` }} />
                <div className="evaluation-white" style={{ height: `${whitePercent}%` }} />
                <span
                  className={`evaluation-score ${whitePercent >= 50 ? 'score-white-side' : 'score-black-side'}`}
                  style={whitePercent >= 50 ? { bottom: 5 } : { top: 5 }}
                >
                  {evaluation ?? '0.00'}
                </span>
              </div>
            </div>
            <div className={`chessboard ${editing ? 'editing' : ''}`} key={positionVersion} role="grid" aria-label="Chessboard">
            {[...Array(8).keys()].map((rank) => [...Array(8).keys()].map((file) => {
              const boardRank = blackPerspective ? 7 - rank : rank
              const boardFile = blackPerspective ? 7 - file : file
              const square = `${String.fromCharCode(97 + boardFile)}${8 - boardRank}` as ChessSquare
              const piece = board[boardRank][boardFile]
              const light = (boardRank + boardFile) % 2 === 0
              const last = !editing && moves.length > 0 && (moves[moves.length - 1].from === square || moves[moves.length - 1].to === square)
              const glyph = piece ? GLYPHS[`${piece.color}${piece.type.toUpperCase()}`] : ''
              const name = piece ? `${NAMES[piece.type]} ${piece.color === 'w' ? 'white' : 'black'} on ${square}` : `Empty ${square}`
              return <button key={square} type="button" role="gridcell" aria-label={name} aria-pressed={selected === square} className={`square ${light ? 'light-square' : 'dark-square'}${selected === square ? ' selected-square' : ''}${last ? ' last-move' : ''}`} onClick={() => onSquareClick(square)}>
                {file === 0 && <span className="rank-label">{8 - boardRank}</span>}{rank === 7 && <span className="file-label">{String.fromCharCode(97 + boardFile)}</span>}{glyph && <span className={`piece ${piece?.color === 'w' ? 'white-piece' : 'black-piece'}`}>{glyph}</span>}{editing && !piece && <span className="empty-square-dot" />}
              </button>
            }))}
            </div>
          </div>
          <div className="board-toolbar"><button className={`text-button ${editing ? 'active-text-button' : ''}`} type="button" onClick={() => { setEditing((value) => !value); setSelected(null) }}><Square size={14} /> {editing ? 'Done editing' : 'Edit position'}</button><div className="toolbar-divider" /><button className={`text-button perspective-toggle ${blackPerspective ? 'active-text-button' : ''}`} type="button" aria-label="Flip board orientation" aria-pressed={blackPerspective} onClick={() => { setBlackPerspective((value) => !value); setSelected(null) }}>{blackPerspective ? 'Black POV' : 'White POV'}</button><button className="icon-button compact" type="button" title="Undo move" aria-label="Undo move" onClick={() => { const next = new Chess(game.fen()); next.undo(); syncPosition(next) }} disabled={!moves.length}><RotateCcw size={15} /></button><button className="icon-button compact" type="button" title="Reset board" aria-label="Reset board" onClick={() => { syncPosition(new Chess()); setEditing(false) }}><Trash2 size={15} /></button><span className="move-count">{moves.length} PLY</span></div>
          {editing ? <div className="editor-tools"><div className="piece-palette" aria-label="Choose piece to place">{PALETTE.map((code) => <button key={code} type="button" className={`palette-piece ${paletteChoice === code ? 'palette-selected' : ''}`} title={`${code[0] === 'w' ? 'White' : 'Black'} ${NAMES[code[1].toLowerCase() as PieceSymbol]}`} aria-label={`${code[0] === 'w' ? 'White' : 'Black'} ${NAMES[code[1].toLowerCase() as PieceSymbol]}`} aria-pressed={paletteChoice === code} onClick={() => setPaletteChoice(code)}>{GLYPHS[code]}</button>)}<button type="button" className={`palette-clear ${paletteChoice === 'clear' ? 'palette-selected' : ''}`} title="Erase square" aria-label="Erase square" onClick={() => setPaletteChoice('clear')}><X size={16} /></button></div><label className="turn-select-label" htmlFor="turn-select">To move</label><select id="turn-select" value={game.turn()} onChange={(event) => syncPosition(new Chess(boardFen(game.board(), event.target.value as Color)))}><option value="w">White</option><option value="b">Black</option></select></div> : <div className="move-history">{moves.length ? visibleMoves.map((move, index) => <span className="move-chip" key={`${move.color}-${index}`}>{move.color === 'w' && <b>{Math.floor((moves.length - visibleMoves.length + index) / 2) + 1}.</b>}{move.san}</span>) : <span className="empty-history">Starting position. Click a piece, then a destination to explore.</span>}</div>}
        </section>

        <section className="panel analysis-panel" aria-labelledby="analysis-heading">
          <div className="panel-heading"><div className="step-number">03</div><div><p className="panel-kicker">ENGINE REVIEW</p><h2 id="analysis-heading">The idea</h2></div><Activity className="heading-icon" size={18} /></div>
          <div className="engine-status"><span className={`status-light ${engineState}`} /><span>{engineState === 'loading' ? 'Waking up the engine' : engineState === 'error' ? 'Engine could not start' : engineState === 'analyzing' ? `Searching · depth ${completedDepth || '...'}` : engineState === 'stopping' ? 'Finishing search' : 'Ready to analyze'}</span><span className="engine-build">19.0.1 LITE</span></div>
          <div className="analysis-result" aria-live="polite">{bestMove ? <><p className="result-label"><Sparkles size={14} /> TOP ENGINE MOVE</p><div className="best-move">{bestMove.san}</div><div className="result-meta"><span>{evaluation ?? 'Evaluating'}</span><span>{completedDepth ? `DEPTH ${completedDepth}` : 'LINE FOUND'}</span></div><div className="pv-box"><span className="pv-label">PRINCIPAL VARIATION</span><p>{pv.length ? pv.join(' ') : bestMove.san}</p></div><button className="button button-dark button-wide play-line" type="button" onClick={playBestMove}><Swords size={15} /> Play move on board</button></> : <div className="empty-analysis"><div className="idea-mark"><Sparkles size={21} /></div><p>{engineState === 'analyzing' ? 'Looking for the strongest continuation...' : 'A good move often has a quiet reason.'}</p><span>{engineState === 'error' ? 'Reload the page to try the local engine again.' : 'The best line will appear here with its evaluation.'}</span></div>}</div>
          <div className="analysis-settings"><label htmlFor="depth-range">Search depth <strong>{depth}</strong></label><input id="depth-range" type="range" min="12" max="22" step="2" value={depth} onChange={(event) => setDepth(Number(event.target.value))} /><div className="range-labels"><span>Quicker</span><span>Deeper</span></div></div>
          {engineState === 'analyzing' ? <button className="button button-outline button-wide" type="button" onClick={stopAnalysis}><X size={15} /> Stop analysis</button> : <button className="button button-accent button-wide" type="button" onClick={analyze} disabled={engineState !== 'ready'}><Activity size={16} /> {engineState === 'loading' ? 'Loading Stockfish...' : engineState === 'stopping' ? 'Stopping search...' : 'Analyze position'}<ChevronDown size={15} className="button-arrow" /></button>}
          <div className="brilliant-note"><Sparkles size={14} /><p><strong>About brilliant moves</strong> Labels differ by platform. This shows the engine's strongest line; it cannot promise a "brilliant" badge.</p></div>
          <a className="engine-credit" href="https://github.com/nmrugg/stockfish.js" target="_blank" rel="noreferrer">Stockfish.js · GPL-3.0 <ExternalLink size={12} /></a>
        </section>
      </section>
      <footer className="page-footer"><span>QUIET SQUARE <span className="footer-separator">/</span> BUILT FOR STUDY</span><span>Screen capture and analysis stay in this browser. Use engine review for practice, not during rated games.</span></footer>
    </main>
  )
}

export default App