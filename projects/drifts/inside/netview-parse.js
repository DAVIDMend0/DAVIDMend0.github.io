/* ==========================================================================
   netview-parse.js: reads a TensorFlow Lite model (.tflite) in the browser
   --------------------------------------------------------------------------
   A .tflite file is a FlatBuffer (schema: tensorflow/lite/schema/schema.fbs).
   This reads only what the viewer needs: operators, tensors (shape, type,
   whether they hold learned weights), graph inputs/outputs and a few layer
   options (stride, padding, activation). No libraries.

   parseTflite(arrayBuffer) -> {
     description, version,
     inputs: [tensorIndex], outputs: [tensorIndex],
     tensors: [{ name, shape, type, constant, bytes }],
     ops: [{ type, inputs, outputs, options }]
   }
   ========================================================================== */
(function (root) {
  'use strict';

  // BuiltinOperator enum (schema.fbs), by code
  const OPS = ('ADD AVERAGE_POOL_2D CONCATENATION CONV_2D DEPTHWISE_CONV_2D DEPTH_TO_SPACE DEQUANTIZE ' +
    'EMBEDDING_LOOKUP FLOOR FULLY_CONNECTED HASHTABLE_LOOKUP L2_NORMALIZATION L2_POOL_2D ' +
    'LOCAL_RESPONSE_NORMALIZATION LOGISTIC LSH_PROJECTION LSTM MAX_POOL_2D MUL RELU RELU_N1_TO_1 RELU6 ' +
    'RESHAPE RESIZE_BILINEAR RNN SOFTMAX SPACE_TO_DEPTH SVDF TANH CONCAT_EMBEDDINGS SKIP_GRAM CALL CUSTOM ' +
    'EMBEDDING_LOOKUP_SPARSE PAD UNIDIRECTIONAL_SEQUENCE_RNN GATHER BATCH_TO_SPACE_ND SPACE_TO_BATCH_ND ' +
    'TRANSPOSE MEAN SUB DIV SQUEEZE UNIDIRECTIONAL_SEQUENCE_LSTM STRIDED_SLICE BIDIRECTIONAL_SEQUENCE_RNN EXP ' +
    'TOPK_V2 SPLIT LOG_SOFTMAX DELEGATE BIDIRECTIONAL_SEQUENCE_LSTM CAST PRELU MAXIMUM ARG_MAX MINIMUM LESS ' +
    'NEG PADV2 GREATER GREATER_EQUAL LESS_EQUAL SELECT SLICE SIN TRANSPOSE_CONV SPARSE_TO_DENSE TILE ' +
    'EXPAND_DIMS EQUAL NOT_EQUAL LOG SUM SQRT RSQRT SHAPE POW ARG_MIN FAKE_QUANT REDUCE_PROD REDUCE_MAX PACK ' +
    'LOGICAL_OR ONE_HOT LOGICAL_AND LOGICAL_NOT UNPACK REDUCE_MIN FLOOR_DIV REDUCE_ANY SQUARE ZEROS_LIKE FILL ' +
    'FLOOR_MOD RANGE RESIZE_NEAREST_NEIGHBOR LEAKY_RELU SQUARED_DIFFERENCE MIRROR_PAD ABS SPLIT_V UNIQUE CEIL ' +
    'REVERSE_V2 ADD_N GATHER_ND COS WHERE RANK ELU REVERSE_SEQUENCE MATRIX_DIAG QUANTIZE MATRIX_SET_DIAG ROUND ' +
    'HARD_SWISH IF WHILE NON_MAX_SUPPRESSION_V4 NON_MAX_SUPPRESSION_V5 SCATTER_ND SELECT_V2 DENSIFY ' +
    'SEGMENT_SUM BATCH_MATMUL PLACEHOLDER_FOR_GREATER_OP_CODES CUMSUM CALL_ONCE BROADCAST_TO RFFT2D CONV_3D ' +
    'IMAG REAL COMPLEX_ABS HASHTABLE HASHTABLE_FIND HASHTABLE_IMPORT HASHTABLE_SIZE REDUCE_ALL ' +
    'CONV_3D_TRANSPOSE VAR_HANDLE READ_VARIABLE ASSIGN_VARIABLE BROADCAST_ARGS RANDOM_STANDARD_NORMAL ' +
    'BUCKETIZE RANDOM_UNIFORM MULTINOMIAL GELU DYNAMIC_UPDATE_SLICE RELU_0_TO_1 UNSORTED_SEGMENT_PROD ' +
    'UNSORTED_SEGMENT_MAX UNSORTED_SEGMENT_SUM ATAN2 UNSORTED_SEGMENT_MIN SIGN BITCAST BITWISE_XOR RIGHT_SHIFT').split(' ');

  // TensorType enum: name and bytes per element
  const TYPES = [['float32', 4], ['float16', 2], ['int32', 4], ['uint8', 1], ['int64', 8], ['string', 1],
    ['bool', 1], ['int16', 2], ['complex64', 8], ['int8', 1], ['float64', 8], ['complex128', 16],
    ['uint64', 8], ['resource', 0], ['variant', 0], ['uint32', 4], ['uint16', 2], ['int4', 0.5]];
  const ACT = ['none', 'relu', 'relu_n1_to_1', 'relu6', 'tanh', 'sign_bit'];
  const PAD = ['same', 'valid'];

  function parseTflite(buffer) {
    const dv = new DataView(buffer);
    const u8 = new Uint8Array(buffer);
    const i32 = (p) => dv.getInt32(p, true);
    const u32 = (p) => dv.getUint32(p, true);
    const u16 = (p) => dv.getUint16(p, true);

    // ----- FlatBuffer primitives -----
    function field(table, idx) {             // byte position of field idx, or 0 if absent
      const vt = table - i32(table);
      const vtLen = u16(vt);
      const o = 4 + idx * 2;
      if (o >= vtLen) return 0;
      const off = u16(vt + o);
      return off ? table + off : 0;
    }
    const ref = (p) => p + u32(p);            // follow an offset
    function table(t, idx) { const p = field(t, idx); return p ? ref(p) : 0; }
    function vec(t, idx) {                    // { start, len } of a vector field
      const p = field(t, idx);
      if (!p) return { start: 0, len: 0 };
      const v = ref(p);
      return { start: v + 4, len: u32(v) };
    }
    function vecI32(t, idx) { const v = vec(t, idx); const out = []; for (let i = 0; i < v.len; i++) out.push(i32(v.start + i * 4)); return out; }
    function vecTables(t, idx) { const v = vec(t, idx); const out = []; for (let i = 0; i < v.len; i++) out.push(ref(v.start + i * 4)); return out; }
    function str(t, idx) {
      const p = field(t, idx);
      if (!p) return '';
      const s = ref(p);
      return new TextDecoder().decode(u8.subarray(s + 4, s + 4 + u32(s)));
    }
    const scalar = (t, idx, get, def) => { const p = field(t, idx); return p ? get(p) : def; };
    const i8 = (p) => dv.getInt8(p);

    // ----- Model -----
    const model = ref(0);
    const version = scalar(model, 0, u32, 0);
    const opcodes = vecTables(model, 1).map((oc) => {
      const deprecated = scalar(oc, 0, i8, 0);
      const builtin = scalar(oc, 3, i32, 0);
      const code = Math.max(deprecated, builtin);   // newer files use builtin_code, older ones the int8
      const name = OPS[code] || ('OP_' + code);
      return name === 'CUSTOM' ? (str(oc, 1) || 'CUSTOM') : name;
    });
    const bufferSizes = vecTables(model, 4).map((b) => vec(b, 0).len);
    const description = str(model, 3);

    const sg = vecTables(model, 2)[0];         // MediaPipe models have one subgraph
    const tensors = vecTables(sg, 0).map((t) => {
      const shape = vecI32(t, 0);
      const typeCode = scalar(t, 1, i8, 0);
      const buf = scalar(t, 2, u32, 0);
      const bytes = bufferSizes[buf] || 0;
      const [type] = TYPES[typeCode] || ['type' + typeCode];
      return { name: str(t, 3), shape, type, constant: bytes > 0, bytes };
    });

    const ops = vecTables(sg, 3).map((o) => {
      const type = opcodes[scalar(o, 0, u32, 0)];
      const inputs = vecI32(o, 1), outputs = vecI32(o, 2);
      const opt = table(o, 4);
      let options = null;
      if (opt) {
        if (type === 'CONV_2D') options = {
          padding: PAD[scalar(opt, 0, i8, 0)], stride: [scalar(opt, 2, i32, 1), scalar(opt, 1, i32, 1)],
          activation: ACT[scalar(opt, 3, i8, 0)], dilation: [scalar(opt, 5, i32, 1), scalar(opt, 4, i32, 1)]
        };
        else if (type === 'DEPTHWISE_CONV_2D') options = {
          padding: PAD[scalar(opt, 0, i8, 0)], stride: [scalar(opt, 2, i32, 1), scalar(opt, 1, i32, 1)],
          multiplier: scalar(opt, 3, i32, 1), activation: ACT[scalar(opt, 4, i8, 0)],
          dilation: [scalar(opt, 6, i32, 1), scalar(opt, 5, i32, 1)]
        };
        else if (type === 'MAX_POOL_2D' || type === 'AVERAGE_POOL_2D') options = {
          padding: PAD[scalar(opt, 0, i8, 0)], stride: [scalar(opt, 2, i32, 1), scalar(opt, 1, i32, 1)],
          filter: [scalar(opt, 4, i32, 1), scalar(opt, 3, i32, 1)], activation: ACT[scalar(opt, 5, i8, 0)]
        };
        else if (type === 'FULLY_CONNECTED') options = { activation: ACT[scalar(opt, 0, i8, 0)] };
        else if (type === 'ADD' || type === 'MUL' || type === 'SUB') options = { activation: ACT[scalar(opt, 0, i8, 0)] };
        else if (type === 'CONCATENATION') options = { axis: scalar(opt, 0, i32, 0), activation: ACT[scalar(opt, 1, i8, 0)] };
        else if (type === 'TRANSPOSE_CONV') options = { padding: PAD[scalar(opt, 0, i8, 0)], stride: [scalar(opt, 2, i32, 1), scalar(opt, 1, i32, 1)] };
      }
      return { type, inputs, outputs, options };
    });

    return {
      version, description, tensors, ops,
      inputs: vecI32(sg, 1), outputs: vecI32(sg, 2), subgraphName: str(sg, 4)
    };
  }

  root.parseTflite = parseTflite;
  if (typeof module !== 'undefined') module.exports = { parseTflite };
})(typeof window !== 'undefined' ? window : globalThis);
