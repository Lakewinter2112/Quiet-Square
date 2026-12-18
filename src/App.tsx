import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { ArrowUpDown, Camera, Check, ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, ClipboardPaste, Copy, ExternalLink, MonitorUp, Pause, Pencil, Play, Plus, X } from 'lucide-react'
import { Chess, type Color, type Move, type PieceSymbol, type Square as ChessSquare } from 'chess.js'
import './App.css'

type EngineState = 'loading' | 'ready' | 'analyzing' | 'stopping' | 'error'
type EngineLine = { score: number; label: string; moves: string[]; uci: string }

const PIECE_PATH = `${import.meta.env.BASE_URL}pieces/`
const ENGINE_PATH = `${import.meta.env.BASE_URL}engine/stockfish-19-lite-single.js`
// the accuracy review searches every position of the game, so it goes shallower than the live analysis
const REVIEW_DEPTH = 14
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

// engine line as numbered san, like "5... Be7 6. Re1 b5"
function pvToMoves(fen: string, pv: string) {
  const position = new Chess(fen)
  const moves: string[] = []
  for (const uci of pv.split(' ').slice(0, 10)) {
    const [, turn, , , , number] = position.fen().split(' ')
    try {
      const { san } = position.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
      moves.push(turn === 'w' ? `${number}. ${san}` : moves.length ? san : `${number}... ${san}`)
    } catch {
      break
    }
  }
  return moves
}

const moveLabel = (move: Move) => `${move.before.split(' ')[5]}${move.color === 'w' ? '.' : '...'} ${move.san}`

// lichess's win chance curve, evals past 10 pawns either way count as 10
const winPercent = (cp: number) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * Math.max(-1000, Math.min(1000, cp)))) - 1)

// lichess's accuracy formula (https://lichess.org/page/accuracy), chess.com doesnt publish theirs
// cps is white's eval in centipawns for every position of the game, the starting one included
function gameAccuracy(cps: number[], firstColor: Color) {
  const wins = cps.map(winPercent)
  const windowSize = Math.max(2, Math.min(8, Math.floor((wins.length - 1) / 10)))
  const played: Record<Color, { accuracy: number; weight: number }[]> = { w: [], b: [] }
  for (let i = 0; i < wins.length - 1; i++) {
    const color = (i % 2 === 0) === (firstColor === 'w') ? 'w' : 'b'
    const drop = color === 'w' ? wins[i] - wins[i + 1] : wins[i + 1] - wins[i]
    // the + 1 is lichess's allowance for the engine not being perfect
    const accuracy = drop <= 0 ? 100 : Math.max(0, Math.min(100, 103.1668100711649 * Math.exp(-0.04354415386753951 * drop) - 3.166924740191411 + 1))
    // moves made while the eval is swinging around weigh more, so a blunder in a sharp spot doesnt get buried under easy moves
    const start = Math.max(0, i - windowSize + 2)
    const stretch = wins.slice(start, start + windowSize)
    const mean = stretch.reduce((sum, win) => sum + win, 0) / stretch.length
    const weight = Math.max(0.5, Math.min(12, Math.sqrt(stretch.reduce((sum, win) => sum + (win - mean) ** 2, 0) / stretch.length)))
    played[color].push({ accuracy, weight })
  }
  // half weighted mean and half harmonic mean, the harmonic half is what makes blunders hurt
  const side = (color: Color) => {
    const list = played[color]
    if (!list.length) return undefined
    const weighted = list.reduce((sum, move) => sum + move.accuracy * move.weight, 0) / list.reduce((sum, move) => sum + move.weight, 0)
    const harmonic = list.length / list.reduce((sum, move) => sum + 1 / Math.max(1, move.accuracy), 0)
    return (weighted + harmonic) / 2
  }
  return { w: side('w'), b: side('b') }
}

function MoveArrow({ uci, flipped, piece }: { uci: string; flipped: boolean; piece?: string }) {
  // gets the middle of a square in the svg (the svg is 8x8 so each square is 1 unit) so the arrow goes center to center
  // 96.5 is 'a' (char code 97) minus half a square, and y is 8.5 - rank since rank 8 is at the top
  const point = (square: string) => {
    const x = square.charCodeAt(0) - 96.5
    const y = 8.5 - Number(square[1])
    return flipped ? [8 - x, 8 - y] : [x, y]
  }
  const [x1, y1] = point(uci.slice(0, 2))
  const [x2, y2] = point(uci.slice(2, 4))
  const length = Math.hypot(x2 - x1, y2 - y1)
  const neck = length - 0.45
  const angle = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI
  return (
    <svg className="move-arrow" viewBox="0 0 8 8" aria-hidden="true">
      <path transform={`translate(${x1} ${y1}) rotate(${angle})`} d={`M0 -.11H${neck}V-.27L${length} 0L${neck} .27V.11H0Z`} />
      {piece && (
        <>
          <circle cx={x2} cy={y2} r=".3" fill="#fff" opacity=".9" />
          <image href={`${PIECE_PATH}${piece}.svg`} x={x2 - 0.27} y={y2 - 0.27} width=".54" height=".54" />
        </>
      )}
    </svg>
  )
}

function App() {
  const [game, setGame] = useState(() => new Chess())
  const [ply, setPly] = useState(0)
  const [blackPerspective, setBlackPerspective] = useState(false)
  const [selected, setSelected] = useState<ChessSquare | null>(null)
  const [promotion, setPromotion] = useState<{ from: ChessSquare; to: ChessSquare } | null>(null)
  const [drag, setDrag] = useState<{ from: ChessSquare; piece: string; size: number; x: number; y: number } | null>(null)
  const [dragOver, setDragOver] = useState<ChessSquare | null>(null)
  const [editing, setEditing] = useState(false)
  const [editError, setEditError] = useState('')
  const [paletteChoice, setPaletteChoice] = useState('wP')
  const [pasting, setPasting] = useState(false)
  const [pasteText, setPasteText] = useState('')
  const [pasteError, setPasteError] = useState('')
  const [engineState, setEngineState] = useState<EngineState>('loading')
  const [autoAnalyze, setAutoAnalyze] = useState(true)
  const [searchDepth, setSearchDepth] = useState(() => Number(localStorage.getItem('quiet-square-depth')) || 20)
  const [depth, setDepth] = useState(0)
  const [lines, setLines] = useState<EngineLine[]>([])
  const [rejected, setRejected] = useState(false)
  const [reviewScores, setReviewScores] = useState<Record<string, number>>({})
  const [openings, setOpenings] = useState<Record<string, string>>({})
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [capture, setCapture] = useState<string | null>(null)
  const [screenError, setScreenError] = useState('')
  const [copied, setCopied] = useState(false)
  const videoRef = useRef<HTMLVideoElement>(null)
  const boardRef = useRef<HTMLDivElement>(null)
  const dragPieceRef = useRef<HTMLImageElement>(null)
  const moveListRef = useRef<HTMLDivElement>(null)
  const workerRef = useRef<Worker | null>(null)
  const analysisFenRef = useRef('')
  const analysisActiveRef = useRef(false)
  const reviewWorkerRef = useRef<Worker | null>(null)
  const reviewFenRef = useRef<string | null>(null)

  const moves = game.history({ verbose: true })
  const fen = moves[ply]?.before ?? game.fen()
  const position = new Chess(fen)
  const lastMove = moves[ply - 1]
  // every position of the game, the accuracy review goes through them in order
  const gameFens = moves.length ? [moves[0].before, ...moves.map((move) => move.after)] : []
  const missing = gameFens.findIndex((key) => !(key in reviewScores))
  const reviewed = missing === -1 ? gameFens.length : missing

  useEffect(() => {
    const worker = new Worker(ENGINE_PATH)
    workerRef.current = worker
    worker.onmessage = (event: MessageEvent<string>) => {
      const line = String(event.data)
      if (line.includes('uciok')) {
        worker.postMessage('setoption name MultiPV value 3')
        worker.postMessage('isready')
      }
      if (line.includes('readyok')) setEngineState('ready')
      if (line.startsWith('info ') && analysisActiveRef.current) {
        const pv = line.match(/\bpv (.+)$/)?.[1]
        const score = line.match(/\bscore (cp|mate) (-?\d+)/)
        // bound lines are half finished results from the middle of a search, a full line for the same depth comes right after
        if (!pv || !score || /\b(lower|upper)bound\b/.test(line)) return
        const index = Number(line.match(/\bmultipv (\d+)/)?.[1] ?? 1) - 1
        const fen = analysisFenRef.current
        const value = Number(score[2]) * (fen.split(' ')[1] === 'w' ? 1 : -1)
        const mate = score[1] === 'mate'
        const engineLine = {
          score: mate ? (value < 0 ? -10 : 10) : value / 100,
          label: mate ? `${value < 0 ? '-' : ''}M${Math.abs(value)}` : `${value > 0 ? '+' : ''}${(value / 100).toFixed(2)}`,
          moves: pvToMoves(fen, pv),
          uci: pv.split(' ')[0],
        }
        if (index === 0) setDepth(Number(line.match(/\bdepth (\d+)/)?.[1] ?? 0))
        setLines((current) => {
          const next = [...current]
          next[index] = engineLine
          return next
        })
      }
      if (line.startsWith('bestmove ')) {
        // stockfish answers (none) straight away for positions it wont touch, like 9 pawns on one side
        if (analysisActiveRef.current && line.startsWith('bestmove (none)')) setRejected(true)
        analysisActiveRef.current = false
        setEngineState('ready')
      }
    }
    worker.onerror = () => setEngineState('error')
    worker.postMessage('uci')
    return () => { worker.terminate(); workerRef.current = null }
  }, [])

  // separate engine for the accuracy review so it never holds up the live lines
  useEffect(() => {
    const worker = new Worker(ENGINE_PATH)
    reviewWorkerRef.current = worker
    let score = 0
    worker.onmessage = (event: MessageEvent<string>) => {
      const line = String(event.data)
      const match = line.match(/\bscore (cp|mate) (-?\d+)/)
      if (line.startsWith('info ') && match && !/\b(lower|upper)bound\b/.test(line)) {
        // mates count as 10 pawns like lichess does, mate 0 means the side to move is already mated
        const value = match[1] === 'mate' ? (Number(match[2]) > 0 ? 1000 : -1000) : Number(match[2])
        score = reviewFenRef.current?.split(' ')[1] === 'b' ? -value : value
      }
      // if stockfish refuses a position there is no score line, so it keeps the one from the position before
      if (line.startsWith('bestmove ') && reviewFenRef.current) {
        const reviewedFen = reviewFenRef.current
        const cp = score
        reviewFenRef.current = null
        setReviewScores((current) => ({ ...current, [reviewedFen]: cp }))
      }
    }
    worker.postMessage('uci')
    return () => { worker.terminate(); reviewWorkerRef.current = null; reviewFenRef.current = null }
  }, [])

  // opening names are a nice extra, the board works fine if they dont load
  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}openings.json`).then((response) => response.json()).then(setOpenings).catch(() => undefined)
  }, [])

  useEffect(() => {
    if (!stream || !videoRef.current) return
    videoRef.current.srcObject = stream
    void videoRef.current.play().catch(() => undefined)
  }, [stream])

  useEffect(() => () => stream?.getTracks().forEach((track) => track.stop()), [stream])

  // keeps the current move in view when stepping through a long game
  useEffect(() => {
    const list = moveListRef.current
    const current = list?.querySelector<HTMLElement>('.current')
    if (!list) return
    if (!current) list.scrollTop = 0
    else if (current.offsetTop < list.scrollTop || current.offsetTop + current.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = current.offsetTop - list.clientHeight / 2
    }
  }, [ply])

  const stopSearch = () => {
    if (!analysisActiveRef.current) return
    analysisActiveRef.current = false
    setEngineState('stopping')
    workerRef.current?.postMessage('stop')
  }

  const syncPosition = (next: Chess, nextPly = next.history().length) => {
    stopSearch()
    analysisFenRef.current = ''
    setGame(next)
    setPly(nextPly)
    setSelected(null)
    setPromotion(null)
    setDrag(null)
    setDragOver(null)
    setLines([])
    setDepth(0)
    setRejected(false)
    setEditError('')
  }

  // the game up to a given ply, so a move made while looking back replaces the moves after it
  const lineUpTo = (length: number) => {
    const next = new Chess(moves[0]?.before ?? game.fen())
    for (const move of moves.slice(0, length)) next.move(move.san)
    return next
  }

  const playMove = (move: { from: string; to: string; promotion?: string }) => {
    const next = lineUpTo(ply)
    next.move(move)
    syncPosition(next)
  }

  const playLine = (uci: string) => playMove({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })

  const tryMove = (from: ChessSquare, to: ChessSquare) => {
    const move = position.moves({ square: from, verbose: true }).find((candidate) => candidate.to === to)
    if (!move) return false
    if (move.promotion) setPromotion({ from, to })
    else playMove({ from, to })
    return true
  }

  const goTo = (target: number) => {
    if (target >= 0 && target <= moves.length && target !== ply) syncPosition(game, target)
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement) return
      if (event.key === 'ArrowLeft') goTo(ply - 1)
      if (event.key === 'ArrowRight') goTo(ply + 1)
      if (event.key === 'Escape') setPromotion(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  const placePiece = (square: ChessSquare) => {
    const piece = paletteChoice === 'clear' ? null : { square, color: paletteChoice[0] as Color, type: paletteChoice[1].toLowerCase() as PieceSymbol }
    // each side only gets one king, so placing a king moves it instead of adding another
    const rows = position.board().map((row) => row.map((current) => (piece?.type === 'k' && current?.type === 'k' && current.color === piece.color ? null : current)))
    rows[8 - Number(square[1])][square.charCodeAt(0) - 97] = piece
    try {
      syncPosition(new Chess(boardFen(rows, position.turn())))
    } catch (error) {
      setEditError(`Can't do that: ${(error as Error).message.replace('Invalid FEN: ', '')}.`)
    }
  }

  const onSquareClick = (square: ChessSquare) => {
    if (editing) return placePiece(square)
    if (selected && selected !== square && tryMove(selected, square)) return
    setSelected(position.get(square)?.color === position.turn() ? square : null)
  }

  const squareAt = (x: number, y: number) => document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-square]')?.dataset.square as ChessSquare | undefined

  // the board grabs the pointer so the drag keeps working outside it, a plain click just ends up selecting the piece
  const startDrag = (event: ReactPointerEvent<HTMLButtonElement>, square: ChessSquare) => {
    const piece = position.get(square)
    if (editing || event.button !== 0 || !piece || piece.color !== position.turn()) return
    boardRef.current?.setPointerCapture(event.pointerId)
    setSelected(square)
    setDrag({ from: square, piece: `${piece.color}${piece.type.toUpperCase()}`, size: event.currentTarget.offsetWidth, x: event.clientX, y: event.clientY })
  }

  // moves the dragged piece straight in the dom so the whole board doesnt rerender on every pointer move
  const moveDrag = (event: ReactPointerEvent) => {
    if (!drag || !dragPieceRef.current) return
    dragPieceRef.current.style.left = `${event.clientX - drag.size / 2}px`
    dragPieceRef.current.style.top = `${event.clientY - drag.size / 2}px`
    setDragOver(squareAt(event.clientX, event.clientY) ?? null)
  }

  const endDrag = (event: ReactPointerEvent) => {
    if (!drag) return
    const to = squareAt(event.clientX, event.clientY)
    setDrag(null)
    setDragOver(null)
    if (to && to !== drag.from) tryMove(drag.from, to)
  }

  const parsePasted = (text: string) => {
    try {
      return new Chess(text)
    } catch {
      // not a fen, try it as a pgn (this one throws too if it isnt)
      const pasted = new Chess()
      pasted.loadPgn(text)
      return pasted
    }
  }

  const loadPasted = () => {
    try {
      syncPosition(parsePasted(pasteText.trim()))
    } catch {
      setPasteError("That doesn't look like a FEN or a PGN.")
      return
    }
    setPasting(false)
    setPasteText('')
    setPasteError('')
    setEditing(false)
  }

  const analyze = () => {
    const worker = workerRef.current
    if (!worker || engineState !== 'ready') return
    analysisFenRef.current = fen
    analysisActiveRef.current = true
    setLines([])
    setDepth(0)
    setRejected(false)
    setEngineState('analyzing')
    worker.postMessage(`position fen ${fen}`)
    worker.postMessage(`go depth ${searchDepth}`)
  }

  // runs every render but only starts a search once the engine is free and this position hasnt been analyzed yet.
  // layout effect on purpose, a normal effect can run a bit late with old values and start a search at a depth you already moved off
  useLayoutEffect(() => {
    if (autoAnalyze && !editing && engineState === 'ready' && !position.isGameOver() && analysisFenRef.current !== fen) analyze()
  })

  // same idea for the review, whenever its engine is free it starts on the first position without a score
  useEffect(() => {
    const worker = reviewWorkerRef.current
    if (!worker || !autoAnalyze || reviewFenRef.current || reviewed === gameFens.length) return
    reviewFenRef.current = gameFens[reviewed]
    worker.postMessage(`position fen ${gameFens[reviewed]}`)
    worker.postMessage(`go depth ${REVIEW_DEPTH}`)
  })

  const toggleEngine = () => {
    stopSearch()
    // forget what was analyzed so resuming searches this position again
    analysisFenRef.current = ''
    setAutoAnalyze(!autoAnalyze)
  }

  const changeDepth = (value: number) => {
    localStorage.setItem('quiet-square-depth', String(value))
    setSearchDepth(value)
    stopSearch()
    // same trick as resuming, the next render searches again at the new depth
    analysisFenRef.current = ''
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
  const copyFen = async () => { await navigator.clipboard.writeText(fen); setCopied(true); window.setTimeout(() => setCopied(false), 1500) }
  const newBoard = () => { syncPosition(new Chess()); setEditing(false) }

  const board = position.board()
  const targets = selected ? position.moves({ square: selected, verbose: true }).map((move) => move.to) : []
  const promotionFile = promotion ? promotion.to.charCodeAt(0) - 97 : 0
  // engine lines are ranked, so the first one promoting on this square is the piece it likes most
  const enginePromotion = promotion && lines.find((line) => line?.uci.startsWith(`${promotion.from}${promotion.to}`))?.uci[4]
  const opening = moves.slice(0, ply).map((move) => openings[move.after.split(' ').slice(0, 3).join(' ')]).findLast(Boolean)
  const top = lines[0]
  const mated = position.isCheckmate()
  const whitePercent = mated ? (position.turn() === 'w' ? 0 : 100) : Math.max(2, Math.min(98, 50 + 50 * Math.tanh((top?.score ?? 0) / 4)))
  const barLabel = mated ? (position.turn() === 'w' ? '0-1' : '1-0') : !top ? '0.0' : top.label.includes('M') ? top.label : `${top.score > 0 ? '+' : ''}${top.score.toFixed(1)}`
  // only counts the reviewed part of the game, so the numbers fill in while the review catches up
  const accuracy = gameAccuracy(gameFens.slice(0, reviewed).map((key) => reviewScores[key]), moves[0]?.color ?? 'w')
  const status = mated ? `Checkmate, ${position.turn() === 'w' ? 'black' : 'white'} wins` : position.isStalemate() ? 'Stalemate' : position.isDraw() ? 'Draw' : `${position.turn() === 'w' ? 'White' : 'Black'} to move`
  const engineNote = engineState === 'loading' ? 'Starting Stockfish...'
    : engineState === 'error' ? "Stockfish couldn't start in this browser. Reloading the page usually fixes it."
    : position.isGameOver() ? 'The game is over, so there is nothing to analyze.'
    : editing ? 'Analysis picks up again when you finish editing.'
    : rejected ? "Stockfish can't analyze this position, it probably isn't a legal one. Check the pawn count and that the side not to move isn't in check."
    : !autoAnalyze ? 'Paused. Press resume to analyze this position.'
    : 'Thinking...'

  // rows of [white move index, black move index], a game that starts with black gets an empty white cell
  const moveRows: { number: string; cells: (number | null)[] }[] = []
  moves.forEach((move, index) => {
    if (move.color === 'w' || !moveRows.length) moveRows.push({ number: move.before.split(' ')[5], cells: move.color === 'w' ? [index] : [null, index] })
    else moveRows[moveRows.length - 1].cells.push(index)
  })

  return (
    <div className="app">
      <header className="header">
        <span className="brand">quietsquare</span>
        <button className="button" type="button" onClick={newBoard}><Plus size={15} /> New board</button>
      </header>

      <main className="layout">
        <section className="board-column" aria-label="Board">
          <p className="status">
            <span className={`turn-dot ${position.turn() === 'w' ? 'white' : 'black'}`} />
            <strong>{status}</strong>
            {lastMove && <span className="muted"> after {moveLabel(lastMove)}</span>}
          </p>

          <div className="board-wrap">
            <div className="eval-bar" title={`Evaluation ${barLabel}`} aria-label={`Evaluation ${barLabel}`}>
              <div className="eval-white" style={{ height: `${whitePercent}%` }} />
              <span className={`eval-label ${whitePercent >= 50 ? 'on-white' : 'on-black'}`}>{barLabel}</span>
            </div>

            <div
              ref={boardRef}
              className={`chessboard${editing ? ' editing' : ''}`}
              role="grid"
              aria-label="Chessboard"
              onPointerMove={moveDrag}
              onPointerUp={endDrag}
              onPointerCancel={() => { setDrag(null); setDragOver(null) }}
            >
              {[...Array(8).keys()].map((rank) => [...Array(8).keys()].map((file) => {
                const boardRank = blackPerspective ? 7 - rank : rank
                const boardFile = blackPerspective ? 7 - file : file
                const square = `${String.fromCharCode(97 + boardFile)}${8 - boardRank}` as ChessSquare
                const piece = board[boardRank][boardFile]
                const light = (boardRank + boardFile) % 2 === 0
                const last = !editing && (lastMove?.from === square || lastMove?.to === square)
                const target = targets.includes(square)
                const name = piece ? `${NAMES[piece.type]} ${piece.color === 'w' ? 'white' : 'black'} on ${square}` : `Empty ${square}`
                return (
                  <button
                    key={square}
                    type="button"
                    role="gridcell"
                    aria-label={name}
                    aria-pressed={selected === square}
                    className={`square ${light ? 'light-square' : 'dark-square'}${selected === square ? ' selected-square' : ''}${last ? ' last-move' : ''}${drag && dragOver === square ? ' drag-over' : ''}`}
                    data-square={square}
                    onPointerDown={(event) => startDrag(event, square)}
                    onClick={() => onSquareClick(square)}
                  >
                    {file === 0 && <span className="rank-label">{8 - boardRank}</span>}
                    {rank === 7 && <span className="file-label">{String.fromCharCode(97 + boardFile)}</span>}
                    {piece && <img className={`piece${drag?.from === square ? ' dragging' : ''}`} src={`${PIECE_PATH}${piece.color}${piece.type.toUpperCase()}.svg`} alt="" draggable={false} />}
                    {target && <span className={piece ? 'capture-hint' : 'move-hint'} />}
                  </button>
                )
              }))}
              {top && !editing && <MoveArrow uci={top.uci} flipped={blackPerspective} piece={top.uci[4] && `${position.turn()}${top.uci[4].toUpperCase()}`} />}
              {promotion && (
                <div className="promotion-backdrop" onClick={() => { setPromotion(null); setSelected(null) }}>
                  <div className={`promotion-picker${(promotion.to[1] === '8') === blackPerspective ? ' from-bottom' : ''}`} style={{ left: `${(blackPerspective ? 7 - promotionFile : promotionFile) * 12.5}%` }}>
                    {(['q', 'n', 'r', 'b'] as const).map((type) => {
                      const line = lines.find((candidate) => candidate?.uci === `${promotion.from}${promotion.to}${type}`)
                      const label = `Promote to ${NAMES[type].toLowerCase()}${line ? `, engine says ${line.label}` : ''}`
                      return (
                        <button key={type} type="button" className={type === enginePromotion ? 'engine-pick' : ''} aria-label={label} title={label} onClick={(event) => { event.stopPropagation(); playMove({ ...promotion, promotion: type }) }}>
                          <img src={`${PIECE_PATH}${position.turn()}${type.toUpperCase()}.svg`} alt="" draggable={false} />
                          {line && <span className="promotion-eval">{line.label}</span>}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="board-controls">
            <button className="button" type="button" onClick={() => { setBlackPerspective(!blackPerspective); setSelected(null) }}><ArrowUpDown size={15} /> Flip board</button>
            <button className={`button${editing ? ' active' : ''}`} type="button" aria-pressed={editing} onClick={() => { setEditing(!editing); setSelected(null); setEditError('') }}><Pencil size={14} /> {editing ? 'Done editing' : 'Edit position'}</button>            <div className="move-nav">
              <button className="button icon" type="button" title="First move" aria-label="First move" onClick={() => goTo(0)} disabled={!ply}><ChevronFirst size={17} /></button>
              <button className="button icon" type="button" title="Previous move" aria-label="Previous move" onClick={() => goTo(ply - 1)} disabled={!ply}><ChevronLeft size={17} /></button>
              <button className="button icon" type="button" title="Next move" aria-label="Next move" onClick={() => goTo(ply + 1)} disabled={ply === moves.length}><ChevronRight size={17} /></button>
              <button className="button icon" type="button" title="Last move" aria-label="Last move" onClick={() => goTo(moves.length)} disabled={ply === moves.length}><ChevronLast size={17} /></button>
            </div>
          </div>

          {editing && (
            <div className="editor">
              <div className="palette" aria-label="Choose a piece to place">
                {PALETTE.map((code) => {
                  const label = `${code[0] === 'w' ? 'White' : 'Black'} ${NAMES[code[1].toLowerCase() as PieceSymbol].toLowerCase()}`
                  return (
                    <button key={code} type="button" className={paletteChoice === code ? 'chosen' : ''} title={label} aria-label={label} aria-pressed={paletteChoice === code} onClick={() => setPaletteChoice(code)}>
                      <img src={`${PIECE_PATH}${code}.svg`} alt="" draggable={false} />
                    </button>
                  )
                })}
                <button type="button" className={`eraser${paletteChoice === 'clear' ? ' chosen' : ''}`} title="Erase" aria-label="Erase" aria-pressed={paletteChoice === 'clear'} onClick={() => setPaletteChoice('clear')}><X size={18} /></button>
              </div>
              <div className="editor-footer">
                <span className="muted">Click a square to place the piece.</span>
                <label>
                  To move{' '}
                  <select value={position.turn()} onChange={(event) => syncPosition(new Chess(boardFen(position.board(), event.target.value as Color)))}>
                    <option value="w">White</option>
                    <option value="b">Black</option>
                  </select>
                </label>
              </div>
              {editError && <p className="error">{editError}</p>}
            </div>
          )}
        </section>

        <aside className="side">
          <section className="card" aria-labelledby="engine-heading">
            <div className="card-head">
              <h2 id="engine-heading">Engine</h2>
              {lines.length > 0 && <span className="muted">depth {depth}{engineState === 'analyzing' && ` of ${searchDepth}`}, top {lines.length === 1 ? 'line' : `${lines.length} lines`}</span>}
              <button className="button card-action" type="button" onClick={toggleEngine} disabled={engineState === 'loading' || engineState === 'error'}>
                {autoAnalyze ? <><Pause size={14} /> Pause</> : <><Play size={14} /> Resume</>}
              </button>
            </div>
            {lines.length && !editing ? (
              <div className="lines">
                {lines.map((line, index) => (
                  <button key={index} className="line" type="button" title={`Play ${line.moves[0]?.replace(/^\d+\.+ /, '')}`} onClick={() => playLine(line.uci)}>
                    <span className={`score ${line.score >= 0 ? 'white-ahead' : 'black-ahead'}`}>{line.label}</span>
                    <span className="line-moves"><strong>{line.moves[0]}</strong> {line.moves.slice(1).join(' ')}</span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="card-note">{engineNote}</p>
            )}
            <div className="depth-setting">
              <label htmlFor="depth">Search depth <strong>{searchDepth}</strong></label>
              <input id="depth" type="range" min="12" max="30" step="2" value={searchDepth} onChange={(event) => changeDepth(Number(event.target.value))} />
              <div className="range-labels"><span>Quicker</span><span>Deeper</span></div>
            </div>
          </section>

          <section className="card" aria-labelledby="moves-heading">
            <div className="card-head">
              <h2 id="moves-heading">Moves</h2>
              {opening && <span className="muted opening" title={opening}>{opening}</span>}
            </div>
            {moves.length ? (
              <div className="move-list" ref={moveListRef}>
                {moveRows.map((row) => (
                  <div className="move-row" key={row.number}>
                    <span className="move-number">{row.number}.</span>
                    {[0, 1].map((side) => {
                      const index = row.cells[side]
                      if (index == null) return <span key={side} className="move-cell empty">{side === 0 ? '...' : ''}</span>
                      return <button key={side} type="button" className={`move-cell${index + 1 === ply ? ' current' : ''}`} onClick={() => goTo(index + 1)}>{moves[index].san}</button>
                    })}
                  </div>
                ))}
              </div>
            ) : (
              <p className="card-note">Move a piece to start, or paste a game below.</p>
            )}
            {moves.length > 0 && engineState !== 'error' && (
              <div className="accuracy">
                <span>Accuracy</span>
                {reviewed < gameFens.length && <span className="accuracy-note">{autoAnalyze ? `reviewing ${Math.round((100 * reviewed) / gameFens.length)}%` : 'paused'}</span>}
                <span className="score white-ahead" title="White's accuracy">{accuracy.w?.toFixed(1) ?? '–'}</span>
                <span className="score black-ahead" title="Black's accuracy">{accuracy.b?.toFixed(1) ?? '–'}</span>
              </div>
            )}
          </section>

          <section className="card" aria-labelledby="position-heading">
            <div className="card-head">
              <h2 id="position-heading">Position</h2>
            </div>
            <label className="field-label" htmlFor="fen">FEN</label>
            <div className="fen-row">
              <input id="fen" value={fen} readOnly spellCheck={false} onFocus={(event) => event.target.select()} />
              <button className="button" type="button" onClick={copyFen}>{copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copied' : 'Copy'}</button>
            </div>
            <div className="position-actions">
              <button className={`button${pasting ? ' active' : ''}`} type="button" onClick={() => { setPasting(!pasting); setPasteError('') }}><ClipboardPaste size={14} /> Paste FEN or PGN</button>
              {stream
                ? <button className="button" type="button" onClick={stopSharing}><X size={14} /> Stop sharing</button>
                : <button className="button" type="button" onClick={shareScreen}><MonitorUp size={14} /> Show my screen</button>}
            </div>
            {pasting && (
              <div className="paste">
                <textarea value={pasteText} onChange={(event) => setPasteText(event.target.value)} placeholder="Paste a FEN or a whole PGN here" spellCheck={false} autoFocus aria-label="FEN or PGN" />
                {pasteError && <p className="error">{pasteError}</p>}
                <div className="paste-actions">
                  <button className="button primary" type="button" onClick={loadPasted} disabled={!pasteText.trim()}>Load</button>
                  <button className="button" type="button" onClick={() => { setPasting(false); setPasteError('') }}>Cancel</button>
                </div>
              </div>
            )}
            {screenError && <p className="error">{screenError}</p>}
            {stream && (
              <div className="screen">
                <div className="screen-preview">
                  <video ref={videoRef} className={capture ? 'hidden' : ''} muted playsInline />
                  {capture && <img src={capture} alt="Captured frame of your screen" />}
                  {!capture && <span className="live">LIVE</span>}
                </div>
                <div className="screen-actions">
                  <button className="button" type="button" onClick={captureFrame}><Camera size={14} /> {capture ? 'Capture again' : 'Capture frame'}</button>
                  <span className="muted">Keep it open as a reference while you set up the board.</span>
                </div>
              </div>
            )}
          </section>
        </aside>
      </main>

      <footer className="footer">
        <a href="https://github.com/nmrugg/stockfish.js" target="_blank" rel="noreferrer">Stockfish.js, GPL-3.0 <ExternalLink size={11} /></a>
      </footer>

      {drag && <img ref={dragPieceRef} className="drag-piece" src={`${PIECE_PATH}${drag.piece}.svg`} alt="" style={{ width: drag.size, height: drag.size, left: drag.x - drag.size / 2, top: drag.y - drag.size / 2 }} />}
    </div>
  )
}

export default App
