using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Folego.Infra.Migrations
{
    /// <inheritdoc />
    public partial class Fase3Dividas : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "estrategia_divida",
                table: "configuracoes",
                type: "varchar(20)",
                maxLength: 20,
                nullable: false,
                defaultValue: "Avalanche")
                .Annotation("MySql:CharSet", "utf8mb4");

            migrationBuilder.AddColumn<decimal>(
                name: "extra_divida",
                table: "configuracoes",
                type: "decimal(14,2)",
                precision: 14,
                scale: 2,
                nullable: false,
                defaultValue: 0m);

            migrationBuilder.AddColumn<int>(
                name: "reserva_marco",
                table: "configuracoes",
                type: "int",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<int>(
                name: "reserva_meses",
                table: "configuracoes",
                type: "int",
                nullable: false,
                defaultValue: 6);

            migrationBuilder.CreateTable(
                name: "dividas",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "char(36)", nullable: false, collation: "ascii_general_ci"),
                    nome = table.Column<string>(type: "varchar(200)", maxLength: 200, nullable: false)
                        .Annotation("MySql:CharSet", "utf8mb4"),
                    tipo = table.Column<string>(type: "varchar(20)", maxLength: 20, nullable: false)
                        .Annotation("MySql:CharSet", "utf8mb4"),
                    saldo_devedor = table.Column<decimal>(type: "decimal(14,2)", precision: 14, scale: 2, nullable: false),
                    saldo_em = table.Column<DateOnly>(type: "date", nullable: false),
                    juros_mes = table.Column<int>(type: "int", nullable: false),
                    parcela_minima = table.Column<decimal>(type: "decimal(14,2)", precision: 14, scale: 2, nullable: false),
                    serie_id = table.Column<Guid>(type: "char(36)", nullable: true, collation: "ascii_general_ci"),
                    conta_id = table.Column<Guid>(type: "char(36)", nullable: true, collation: "ascii_general_ci"),
                    quitada_em = table.Column<DateOnly>(type: "date", nullable: true),
                    usuario_id = table.Column<Guid>(type: "char(36)", nullable: false, collation: "ascii_general_ci"),
                    criado_em = table.Column<DateTime>(type: "datetime(6)", nullable: false),
                    atualizado_em = table.Column<DateTime>(type: "datetime(6)", nullable: false),
                    excluido_em = table.Column<DateTime>(type: "datetime(6)", nullable: true),
                    seq_sync = table.Column<long>(type: "bigint", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_dividas", x => x.id);
                    table.ForeignKey(
                        name: "FK_dividas_contas_conta_id",
                        column: x => x.conta_id,
                        principalTable: "contas",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_dividas_series_serie_id",
                        column: x => x.serie_id,
                        principalTable: "series",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_dividas_usuarios_usuario_id",
                        column: x => x.usuario_id,
                        principalTable: "usuarios",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                })
                .Annotation("MySql:CharSet", "utf8mb4");

            migrationBuilder.CreateIndex(
                name: "IX_dividas_conta_id",
                table: "dividas",
                column: "conta_id");

            migrationBuilder.CreateIndex(
                name: "IX_dividas_serie_id",
                table: "dividas",
                column: "serie_id");

            migrationBuilder.CreateIndex(
                name: "IX_dividas_usuario_id_seq_sync",
                table: "dividas",
                columns: new[] { "usuario_id", "seq_sync" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "dividas");

            migrationBuilder.DropColumn(
                name: "estrategia_divida",
                table: "configuracoes");

            migrationBuilder.DropColumn(
                name: "extra_divida",
                table: "configuracoes");

            migrationBuilder.DropColumn(
                name: "reserva_marco",
                table: "configuracoes");

            migrationBuilder.DropColumn(
                name: "reserva_meses",
                table: "configuracoes");
        }
    }
}
